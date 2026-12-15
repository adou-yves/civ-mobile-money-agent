import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { assertKioskAccess } from '../auth/access.js';
import { AuditService } from '../auth/audit.service.js';
import type { RequestMeta } from '../auth/audit.service.js';
import { BUSINESS_CONFIG } from '../config.js';
import type { BusinessConfig } from '../config.js';
import { estimateCommission } from '../domain/commission.js';
import { checkKyc } from '../domain/kyc.js';
import { balanceOf, postingsFor } from '../domain/ledger.js';
import type { Customer, OperationInput } from '../domain/types.js';
import { floatAccount } from '../domain/types.js';
import { dayRange } from '../kiosks/day.js';
import { LedgerStore } from '../store/ledger-store.js';
import type { User } from '../store/ledger-store.js';
import {
  SimulatedWalletGateway,
  WalletGateway,
  phoneFromQr,
} from '../wallets/wallet-gateway.js';
import type { PayMethod } from '../wallets/wallet-gateway.js';
import {
  newOrderCode,
  openKey,
  orderCodeHash,
  sealKey,
} from './abm-signature.js';
import { AbmStore } from './abm-store.js';
import type { AbmDevice, AbmOrder, OrderKind } from './abm-store.js';
import { AbmService, DEVICE_ACTOR } from './abm.service.js';

export interface CreateOrderDto {
  clientId: string;
  kind: OrderKind;
  operator: string;
  amount: number;
  customer?: Customer;
  /** Withdrawal: reference of the e-money the customer already sent the point. */
  operatorRef?: string;
  /** Withdrawal: or ask the operator for the payment (QR, SMS code, approval on the phone). */
  payMethod?: PayMethod;
}

export interface SelfStartDto {
  kind: OrderKind;
  operator: string;
  /** The customer's number, typed at the machine... */
  msisdn?: string;
  /** ...or read from the QR shown in their wallet app. */
  qr?: string;
  /** Withdrawal only; a deposit is whatever notes the customer inserts, up to the limit. */
  amount?: number;
  payMethod?: PayMethod;
  /** ID card read at the machine (when the machine may check IDs): lifts the ID threshold. */
  customer?: { idType?: string; idNumber?: string };
}

/** The machine takes notes only; the smallest CFA franc note is 1 000 F. */
export const DEPOSIT_STEP = 1_000;

/** Codes typed wrong at one machine before it stops accepting codes for a while. */
const MAX_BAD_CODES = 5;
const BAD_CODE_WINDOW_MS = 10 * 60_000;

const OPEN = ['AWAITING_PAYMENT', 'WAITING', 'AT_MACHINE'];

/**
 * Deposits and withdrawals served by the point's ABM, so nobody at the point
 * handles the notes.
 *
 * - With the agent: the agent prepares the operation and hands the customer a
 *   one-time code for the machine. For a withdrawal the customer pays the
 *   e-money first: sent to the point's number (SMS reference), or requested
 *   through the operator by QR, SMS code or approval on their phone.
 * - Self-service: the customer starts it alone at the machine, identified by
 *   their number or their wallet app's QR, below the amount from which an ID
 *   is required; above it, the agent steps in.
 *
 * Deposits: once the machine has counted the notes, the e-money is sent to the
 * customer's wallet automatically when the operator link allows it; otherwise
 * (or if that transfer fails) the agent sends it and confirms (TO_SEND).
 */
@Injectable()
export class AbmOrdersService {
  readonly codeMinutes = Number(process.env.ABM_CODE_MINUTES ?? 15);
  /** Deposits go to the customer's wallet automatically (WALLET_AUTO_PAYOUT=false: the agent sends them). */
  readonly autoPayout = process.env.WALLET_AUTO_PAYOUT !== 'false';
  private badCodes = new Map<string, number[]>();

  constructor(
    private readonly abmStore: AbmStore,
    private readonly abm: AbmService,
    private readonly store: LedgerStore,
    private readonly audit: AuditService,
    private readonly wallets: WalletGateway,
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  /**
   * Largest operation a customer may do alone at the machine. Without an ID
   * check at the machine: just below the ID threshold (above it, the agent
   * steps in). With one (GAB-only edition): up to this limit, ID shown above
   * the threshold.
   */
  get selfMax() {
    return Number(
      process.env.ABM_SELF_MAX_XOF ??
        (this.config.selfIdAtMachine
          ? 1_000_000
          : this.config.kyc.idRequiredFromXof - 1),
    );
  }

  /** Most a customer may do alone without showing an ID. */
  get selfMaxNoId() {
    return Math.min(this.selfMax, this.config.kyc.idRequiredFromXof - 1);
  }

  /** What the app needs to offer each wallet's payment methods. */
  options() {
    return {
      edition: this.config.edition,
      selfMax: this.selfMax,
      selfMaxNoId: this.selfMaxNoId,
      selfIdAtMachine: this.config.selfIdAtMachine,
      autoPayout: this.autoPayout,
      methods: Object.fromEntries(
        ['ORANGE', 'MTN', 'MOOV', 'WAVE'].map((op) => [
          op,
          {
            pay: this.wallets.methods(op),
            payout: this.autoPayout && this.wallets.canPayout(op),
          },
        ]),
      ),
    };
  }

  // ---------- agent side ----------

  async create(
    user: User,
    kioskId: string,
    dto: CreateOrderDto,
    meta?: RequestMeta,
  ) {
    const kiosk = await this.kiosk(user, kioskId);
    if (this.config.edition === 'gab')
      throw new UnprocessableEntityException(
        'this company serves customers at the GABs only (self-service)',
      );
    const again = (await this.abmStore.orders(kioskId)).find(
      (o) => o.clientId === dto.clientId,
    );
    if (again) return this.view(again, true);
    if (!kiosk.active)
      throw new UnprocessableEntityException('this point of sale is closed');
    await this.assertWallet(user.companyId, dto.operator);
    const serving = await this.serving(kioskId);

    const type = dto.kind === 'DEPOSIT' ? 'CASH_IN' : 'CASH_OUT';
    const kyc = checkKyc(this.config.kyc, type, dto.amount, dto.customer);
    if (kyc.missing.length)
      throw new UnprocessableEntityException({
        message: 'customer details missing',
        missing: kyc.missing,
      });

    if (dto.kind === 'DEPOSIT') {
      if (dto.amount % DEPOSIT_STEP)
        throw new UnprocessableEntityException(
          `the machine takes notes only: multiples of ${DEPOSIT_STEP} XOF`,
        );
      // The e-money must be there to send once the machine has the notes.
      if ((await this.freeFloat(kioskId, dto.operator)) < dto.amount)
        throw new UnprocessableEntityException(
          `insufficient balance in ${floatAccount(dto.operator)}`,
        );
    } else {
      if (!dto.operatorRef && !dto.payMethod)
        throw new UnprocessableEntityException({
          message: 'customer details missing',
          missing: ['operatorRef'],
        });
      if (dto.payMethod) {
        this.assertMethod(dto.operator, dto.payMethod);
        if (!dto.customer?.phone)
          throw new UnprocessableEntityException({
            message: 'customer details missing',
            missing: ['phone'],
          });
      } else await this.assertNewRef(kioskId, dto.operatorRef!);
      await this.assertCash(kioskId, serving, dto.amount);
    }

    const code = await this.uniqueCode(kioskId);
    const now = new Date();
    let order = await this.abmStore.addOrder({
      channel: 'AGENT',
      clientId: dto.clientId,
      companyId: user.companyId,
      kioskId,
      kind: dto.kind,
      operator: dto.operator,
      machinePlatform: serving.device.platformCode,
      amount: dto.amount,
      codeHash: orderCodeHash(kioskId, code),
      sealedCode: sealKey(code),
      status: 'WAITING',
      customer: dto.customer,
      operatorRef: dto.payMethod ? undefined : dto.operatorRef,
      createdBy: user.id,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: this.expiry(now),
      codesIssued: 1,
    });
    if (dto.kind === 'WITHDRAWAL' && dto.payMethod)
      order = await this.requestPayment(order, dto.payMethod);
    if (kyc.required)
      await this.audit.log(
        user,
        `ORDER_${dto.kind}`,
        kioskId,
        { amount: dto.amount, operator: dto.operator },
        meta,
      );
    return this.view(order, true);
  }

  /** Orders still needing someone, then the day's finished ones. */
  async list(user: User, kioskId: string, now = new Date()) {
    await this.kiosk(user, kioskId);
    const [from] = dayRange(now.toISOString().slice(0, 10));
    const all = await this.active(kioskId, now);
    return all
      .filter((o) => needsAction(o) || o.createdAt >= from)
      .map((o) => this.view(o, o.status === 'WAITING'));
  }

  async get(user: User, kioskId: string, id: string) {
    const o = await this.order(user, kioskId, id);
    return this.view(o, o.status === 'WAITING');
  }

  /** Withdrawal paid by SMS code: the code the customer received. */
  async otp(user: User, kioskId: string, id: string, otp: string) {
    const o = await this.order(user, kioskId, id);
    return this.view(await this.confirmOtp(o, otp), true);
  }

  /** Deposit: the agent has sent the e-money to the customer. */
  async sent(user: User, kioskId: string, id: string, sentRef: string) {
    const o = await this.order(user, kioskId, id);
    if (o.status !== 'TO_SEND')
      throw new ConflictException('nothing to send for this operation');
    return this.view(
      await this.abmStore.updateOrder(o.id, {
        status: 'DONE',
        sentRef,
        updatedAt: new Date().toISOString(),
      }),
    );
  }

  /**
   * Cancels an operation not served yet. For a paid withdrawal the customer's
   * e-money is with the company, which must send it back: the app says so.
   */
  async cancel(user: User, kioskId: string, id: string, meta?: RequestMeta) {
    const o = await this.order(user, kioskId, id);
    if (
      !['AWAITING_PAYMENT', 'WAITING', 'EXPIRED', 'FAILED'].includes(o.status)
    )
      throw new ConflictException('this operation can no longer be cancelled');
    const done = await this.abmStore.updateOrder(o.id, {
      status: 'CANCELLED',
      updatedAt: new Date().toISOString(),
    });
    await this.audit.log(
      user,
      `ORDER_CANCELLED`,
      kioskId,
      { kind: o.kind, amount: o.amount, operator: o.operator },
      meta,
    );
    return this.view(done);
  }

  /**
   * Paid withdrawal whose code expired or whose machine failed (or a
   * self-service one the customer left): a new code, so the agent finishes it.
   */
  async reissue(user: User, kioskId: string, id: string) {
    const o = await this.order(user, kioskId, id);
    if (
      o.kind !== 'WITHDRAWAL' ||
      !o.operatorRef ||
      !['EXPIRED', 'FAILED'].includes(o.status)
    )
      throw new ConflictException('only a paid withdrawal gets a new code');
    await this.serving(kioskId);
    const code = await this.uniqueCode(kioskId);
    const now = new Date();
    return this.view(
      await this.abmStore.updateOrder(o.id, {
        channel: 'AGENT',
        createdBy: o.channel === 'SELF' ? user.id : o.createdBy,
        status: 'WAITING',
        codeHash: orderCodeHash(kioskId, code),
        sealedCode: sealKey(code),
        message: undefined,
        deviceId: undefined,
        updatedAt: now.toISOString(),
        expiresAt: this.expiry(now),
        codesIssued: o.codesIssued + 1,
      }),
      true,
    );
  }

  // ---------- machine side: the agent's codes ----------

  /** The customer typed a code at the machine. */
  async redeem(device: AbmDevice, code: string, now = new Date()) {
    const recent = (this.badCodes.get(device.id) ?? []).filter(
      (t) => now.getTime() - t < BAD_CODE_WINDOW_MS,
    );
    if (recent.length >= MAX_BAD_CODES)
      throw new HttpException(
        'too many wrong codes: try again in a few minutes',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const hash = orderCodeHash(device.kioskId, code);
    const o = (await this.active(device.kioskId, now)).find(
      (x) =>
        x.codeHash === hash &&
        x.status === 'WAITING' &&
        x.machinePlatform === device.platformCode,
    );
    if (!o) {
      recent.push(now.getTime());
      this.badCodes.set(device.id, recent);
      await this.abmStore.addEvent({
        deviceId: device.id,
        at: now.toISOString(),
        kind: recent.length >= MAX_BAD_CODES ? 'CODES_LOCKED' : 'CODE_REFUSED',
      });
      throw new NotFoundException('unknown or expired code');
    }
    await this.abmStore.updateOrder(o.id, {
      status: 'AT_MACHINE',
      deviceId: device.id,
      updatedAt: now.toISOString(),
    });
    return {
      id: o.id,
      kind: o.kind,
      amount: o.amount,
      wallet: await this.walletName(o),
    };
  }

  // ---------- machine side: self-service ----------

  /**
   * The customer starts a deposit or withdrawal alone at the machine. A deposit
   * goes straight to the notes; a withdrawal waits for the e-money payment.
   */
  async selfStart(device: AbmDevice, dto: SelfStartDto, now = new Date()) {
    const msisdn = dto.msisdn ?? (dto.qr ? phoneFromQr(dto.qr) : null);
    if (!msisdn || !/^0\d{9}$/.test(msisdn))
      throw new BadRequestException(
        dto.qr ? 'QR code not recognised' : 'a 10-digit number is required',
      );
    await this.assertWallet(device.companyId, dto.operator);
    const serving = await this.serving(device.kioskId);
    if (serving.device.id !== device.id)
      throw new UnprocessableEntityException(
        'this machine is not serving customers',
      );

    const hasId = !!(
      this.config.selfIdAtMachine &&
      dto.customer?.idType &&
      dto.customer?.idNumber
    );
    const limit = hasId ? this.selfMax : this.selfMaxNoId;
    let amount: number;
    let method: PayMethod | undefined;
    if (dto.kind === 'DEPOSIT') {
      // Notes up to the limit, as far as the float covers the e-money.
      const float = await this.freeFloat(device.kioskId, dto.operator);
      amount = Math.floor(Math.min(limit, float) / DEPOSIT_STEP) * DEPOSIT_STEP;
      if (amount < DEPOSIT_STEP)
        throw new UnprocessableEntityException(
          `insufficient balance in ${floatAccount(dto.operator)}`,
        );
    } else {
      amount = dto.amount ?? 0;
      if (!Number.isSafeInteger(amount) || amount <= 0)
        throw new BadRequestException('a withdrawal needs an amount');
      if (
        amount > this.selfMax ||
        (amount > limit && !this.config.selfIdAtMachine)
      )
        throw new UnprocessableEntityException({
          message: this.config.selfIdAtMachine
            ? 'above the machine limit'
            : 'above the self-service limit: see the agent',
          code: this.config.selfIdAtMachine ? 'ABOVE_LIMIT' : 'SEE_AGENT',
          limit: this.config.selfIdAtMachine ? this.selfMax : limit,
        });
      if (amount > limit)
        throw new UnprocessableEntityException({
          message: 'an ID is required for this amount',
          code: 'ID_REQUIRED',
          from: this.config.kyc.idRequiredFromXof,
        });
      method = dto.payMethod ?? this.wallets.methods(dto.operator)[0];
      this.assertMethod(dto.operator, method);
      await this.assertCash(device.kioskId, serving, amount);
    }

    let order = await this.abmStore.addOrder({
      channel: 'SELF',
      clientId: `self:${device.id}:${now.getTime()}`,
      companyId: device.companyId,
      kioskId: device.kioskId,
      kind: dto.kind,
      operator: dto.operator,
      machinePlatform: device.platformCode,
      amount,
      codeHash: '',
      sealedCode: '',
      status: 'AT_MACHINE',
      deviceId: device.id,
      customer: {
        phone: msisdn,
        ...(hasId
          ? { idType: dto.customer!.idType, idNumber: dto.customer!.idNumber }
          : {}),
      },
      createdBy: `${DEVICE_ACTOR}${device.serial}`,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: this.expiry(now),
      codesIssued: 0,
    });
    if (method) order = await this.requestPayment(order, method);
    return this.machineView(order);
  }

  /** The machine polls until the customer has paid (withdrawal). */
  async selfStatus(device: AbmDevice, id: string) {
    return this.machineView(await this.selfOrder(device, id));
  }

  async selfOtp(device: AbmDevice, id: string, otp: string) {
    const o = await this.selfOrder(device, id);
    return this.machineView(await this.confirmOtp(o, otp));
  }

  /** The customer gave up at the machine before paying or inserting notes. */
  async selfCancel(device: AbmDevice, id: string) {
    const o = await this.selfOrder(device, id);
    const unpaid =
      o.status === 'AWAITING_PAYMENT' ||
      (o.kind === 'DEPOSIT' && o.status === 'AT_MACHINE');
    if (!unpaid)
      throw new ConflictException('this operation can no longer be cancelled');
    return this.machineView(
      await this.abmStore.updateOrder(o.id, {
        status: 'CANCELLED',
        updatedAt: new Date().toISOString(),
      }),
    );
  }

  // ---------- machine side: both ----------

  /**
   * The machine finished: for a deposit, `amount` is what it counted (at most
   * the amount allowed); for a withdrawal, what it paid (the full amount).
   */
  async complete(
    device: AbmDevice,
    id: string,
    result: { ok: boolean; amount?: number; message?: string },
    now = new Date(),
  ) {
    const o = await this.abmStore.getOrder(id);
    if (!o || o.deviceId !== device.id || o.status !== 'AT_MACHINE')
      throw new NotFoundException('no operation in progress with this id');
    const at = now.toISOString();
    if (!result.ok) {
      await this.abmStore.updateOrder(o.id, {
        status: 'FAILED',
        message: result.message,
        updatedAt: at,
      });
      await this.abmStore.addEvent({
        deviceId: device.id,
        at,
        kind: `ORDER_FAILED_${o.kind}`,
        amount: o.amount,
      });
      return { ok: true, status: 'FAILED' };
    }
    const amount = result.amount ?? o.amount;
    if (
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      amount > o.amount ||
      (o.kind === 'WITHDRAWAL' && amount !== o.amount)
    )
      throw new UnprocessableEntityException(
        o.kind === 'WITHDRAWAL'
          ? 'a withdrawal is paid in full'
          : 'a deposit cannot exceed the amount allowed',
      );

    const op: OperationInput = {
      clientId: `order:${o.id}`,
      type: o.kind === 'DEPOSIT' ? 'CASH_IN' : 'CASH_OUT',
      operator: o.operator,
      viaMachine: o.machinePlatform,
      amount,
      operatorRef: o.operatorRef,
      customer: o.customer as Customer | undefined,
      occurredAt: at,
      // The agent who served the customer is accountable; self-service: the machine.
      recordedBy: o.createdBy,
    };
    if (!(await this.store.findOperation(o.kioskId, op.clientId)))
      await this.store.recordOperation(
        {
          ...op,
          kioskId: o.kioskId,
          kycRequired: checkKyc(this.config.kyc, op.type, amount, op.customer)
            .required,
          commissionEstimate: estimateCommission(
            this.config.commissions,
            op.operator,
            op.type,
            amount,
          ),
        },
        postingsFor(op),
      );
    if (o.kind === 'WITHDRAWAL') await this.abm.creditCounter(device, amount);
    await this.abmStore.addEvent({
      deviceId: device.id,
      at,
      kind: `${o.channel === 'SELF' ? 'SELF' : 'CODE'}_${o.kind}`,
      amount,
    });
    if (o.kind === 'WITHDRAWAL') {
      await this.abmStore.updateOrder(o.id, {
        status: 'DONE',
        cashAmount: amount,
        updatedAt: at,
      });
      return { ok: true, status: 'DONE' };
    }
    // Deposit: send the e-money to the customer's wallet.
    let patch: Partial<AbmOrder> = { status: 'TO_SEND', cashAmount: amount };
    if (this.autoPayout && this.wallets.canPayout(o.operator)) {
      const p = await this.wallets.payout({
        operator: o.operator,
        msisdn: o.customer?.phone ?? '',
        amount,
        reference: o.id,
      });
      patch =
        p.status === 'SUCCEEDED'
          ? { ...patch, payout: p, status: 'DONE', sentRef: p.reference }
          : {
              ...patch,
              payout: p,
              message: `automatic transfer failed: ${p.failure}`,
            };
    }
    await this.abmStore.updateOrder(o.id, { ...patch, updatedAt: at });
    return { ok: true, status: patch.status, sentRef: patch.sentRef ?? null };
  }

  /** Demo simulator: the code of a waiting order, as the customer would type it. */
  codeOf(o: AbmOrder) {
    return openKey(o.sealedCode);
  }

  /** Demo simulator: the SMS code the customer received. */
  demoOtp(o: AbmOrder) {
    const w = this.wallets as unknown as { demoOtp?(id: string): string };
    return o.payment && w.demoOtp
      ? w.demoOtp(o.payment.collectionId)
      : undefined;
  }

  // ---------- helpers ----------

  /**
   * The point's orders, brought up to date: payments the operator confirmed
   * or refused, and codes past their time marked EXPIRED.
   */
  async active(kioskId: string, now = new Date()) {
    const out = [];
    for (const o of await this.abmStore.orders(kioskId))
      out.push(await this.refresh(o, now));
    return out;
  }

  private async refresh(o: AbmOrder, now = new Date()) {
    const at = now.toISOString();
    if (o.status === 'AWAITING_PAYMENT' && o.payment) {
      const c = await this.wallets.collection(o.payment.collectionId);
      if (c?.status === 'SUCCEEDED')
        return this.abmStore.updateOrder(o.id, {
          // Paid: the agent's code becomes usable; at the machine, the notes come out.
          status: o.channel === 'SELF' ? 'AT_MACHINE' : 'WAITING',
          operatorRef: c.reference,
          payment: { ...o.payment, status: 'SUCCEEDED', failure: undefined },
          expiresAt: this.expiry(now),
          updatedAt: at,
        });
      if (c?.status === 'FAILED')
        return this.abmStore.updateOrder(o.id, {
          status: 'FAILED',
          payment: { ...o.payment, status: 'FAILED', failure: c.failure },
          message: `payment refused: ${c.failure ?? 'refused'}`,
          updatedAt: at,
        });
    }
    const unpaidSelf =
      o.channel === 'SELF' && o.status === 'AT_MACHINE' && o.kind === 'DEPOSIT';
    if (
      (o.status === 'WAITING' ||
        o.status === 'AWAITING_PAYMENT' ||
        unpaidSelf) &&
      o.expiresAt < at
    )
      return this.abmStore.updateOrder(o.id, {
        status: 'EXPIRED',
        updatedAt: at,
      });
    return o;
  }

  private async requestPayment(o: AbmOrder, method: PayMethod) {
    const c = await this.wallets.collect({
      operator: o.operator,
      msisdn: o.customer?.phone ?? '',
      amount: o.amount,
      method,
      reference: o.id,
    });
    return this.abmStore.updateOrder(o.id, {
      status: 'AWAITING_PAYMENT',
      payment: {
        method,
        collectionId: c.id,
        status: 'PENDING',
        qrPayload: c.qrPayload,
      },
    });
  }

  private async confirmOtp(o: AbmOrder, otp: string) {
    if (o.status !== 'AWAITING_PAYMENT' || o.payment?.method !== 'OTP')
      throw new ConflictException('no SMS code expected for this operation');
    const c = await this.wallets.confirmOtp(o.payment.collectionId, otp);
    if (c.status === 'PENDING')
      throw new UnprocessableEntityException({
        message: 'wrong SMS code',
        code: 'WRONG_OTP',
      });
    return this.refresh(o);
  }

  private async serving(kioskId: string) {
    const serving = await this.abm.servingMachine(kioskId);
    if (!serving)
      throw new UnprocessableEntityException({
        message: 'no ABM can serve customers at this point right now',
        reason: await this.abm.unavailableReason(kioskId),
      });
    return serving;
  }

  private async assertWallet(companyId: string, operator: string) {
    const platform = (await this.store.listPlatforms(companyId)).find(
      (p) => p.code === operator && p.active,
    );
    if (!platform || platform.kind !== 'MOBILE_MONEY')
      throw new UnprocessableEntityException(
        `${operator} is not an active wallet platform`,
      );
  }

  private assertMethod(operator: string, method: PayMethod) {
    if (!this.wallets.methods(operator).includes(method))
      throw new UnprocessableEntityException(
        `${operator} does not offer ${method} payment here`,
      );
  }

  /** Float not yet promised to open deposits. */
  private async freeFloat(kioskId: string, operator: string) {
    const float = balanceOf(
      await this.store.balances(kioskId),
      floatAccount(operator),
    );
    const reserved = (await this.active(kioskId))
      .filter(
        (o) =>
          OPEN.includes(o.status) &&
          o.kind === 'DEPOSIT' &&
          o.operator === operator,
      )
      .reduce((s, o) => s + o.amount, 0);
    return float - reserved;
  }

  private async assertCash(
    kioskId: string,
    serving: { cash: number; smallestNote: number },
    amount: number,
  ) {
    if (amount % serving.smallestNote)
      throw new UnprocessableEntityException(
        `the machine pays multiples of ${serving.smallestNote} XOF`,
      );
    const reserved = (await this.active(kioskId))
      .filter((o) => OPEN.includes(o.status) && o.kind === 'WITHDRAWAL')
      .reduce((s, o) => s + o.amount, 0);
    if (serving.cash - reserved < amount)
      throw new UnprocessableEntityException(
        'the machine does not hold enough cash for this withdrawal',
      );
  }

  private expiry(now: Date) {
    return new Date(now.getTime() + this.codeMinutes * 60_000).toISOString();
  }

  private async walletName(o: AbmOrder) {
    return (
      (await this.store.listPlatforms(o.companyId)).find(
        (p) => p.code === o.operator,
      )?.name ?? o.operator
    );
  }

  private async uniqueCode(kioskId: string) {
    const live = new Set(
      (await this.active(kioskId))
        .filter((o) => o.status === 'WAITING')
        .map((o) => o.codeHash),
    );
    for (;;) {
      const code = newOrderCode();
      if (!live.has(orderCodeHash(kioskId, code))) return code;
    }
  }

  private async assertNewRef(kioskId: string, ref: string) {
    const used =
      (await this.store.findByOperatorRef(kioskId, ref)) ||
      (await this.abmStore.orders(kioskId)).some(
        (o) => o.operatorRef === ref && o.status !== 'CANCELLED',
      );
    if (used)
      throw new ConflictException(`operator reference ${ref} already recorded`);
  }

  private async kiosk(user: User, kioskId: string) {
    const k = await this.store.getKiosk(kioskId);
    if (!k || k.companyId !== user.companyId)
      throw new NotFoundException(`point of sale ${kioskId} not found`);
    assertKioskAccess(user, k);
    return k;
  }

  private async order(user: User, kioskId: string, id: string) {
    await this.kiosk(user, kioskId);
    const o = await this.abmStore.getOrder(id);
    if (!o || o.kioskId !== kioskId)
      throw new NotFoundException('operation not found');
    return this.refresh(o);
  }

  private async selfOrder(device: AbmDevice, id: string) {
    const o = await this.abmStore.getOrder(id);
    if (!o || o.deviceId !== device.id || o.channel !== 'SELF')
      throw new NotFoundException('no operation in progress with this id');
    return this.refresh(o);
  }

  private paymentView(o: AbmOrder) {
    if (!o.payment) return null;
    return {
      method: o.payment.method,
      status: o.payment.status,
      qrPayload: o.payment.qrPayload ?? null,
      failure: o.payment.failure ?? null,
      // Simulated operators only: the SMS code the customer would read on their phone.
      ...(this.wallets instanceof SimulatedWalletGateway &&
      o.payment.method === 'OTP' &&
      o.payment.status === 'PENDING'
        ? { demoOtp: this.demoOtp(o) ?? null }
        : {}),
    };
  }

  /** What the machine needs to drive its screen. */
  private async machineView(o: AbmOrder) {
    return {
      id: o.id,
      kind: o.kind,
      status: o.status,
      /** Deposit: the most the customer may insert; withdrawal: the amount to pay. */
      amount: o.amount,
      /** Deposit without ID: showing an ID at the machine raises the limit to this. */
      idRaisesLimitTo:
        o.kind === 'DEPOSIT' &&
        this.config.selfIdAtMachine &&
        !o.customer?.idNumber &&
        o.status === 'AT_MACHINE'
          ? this.selfMax
          : null,
      wallet: await this.walletName(o),
      payment: this.paymentView(o),
      message: o.message ?? null,
    };
  }

  view(o: AbmOrder, withCode = false) {
    return {
      id: o.id,
      clientId: o.clientId,
      channel: o.channel,
      kind: o.kind,
      operator: o.operator,
      amount: o.amount,
      cashAmount: o.cashAmount ?? null,
      status: o.status,
      needsAction: needsAction(o),
      code:
        withCode && o.status === 'WAITING' && o.sealedCode
          ? openKey(o.sealedCode)
          : null,
      expiresAt: o.expiresAt,
      customerPhone: o.customer?.phone ?? null,
      operatorRef: o.operatorRef ?? null,
      sentRef: o.sentRef ?? null,
      payment: this.paymentView(o),
      autoSent: o.payout?.status === 'SUCCEEDED',
      message: o.message ?? null,
      createdBy: o.createdBy,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      codesIssued: o.codesIssued,
      servedBy: o.deviceId ? `${DEVICE_ACTOR}${o.deviceId}` : null,
    };
  }
}

/**
 * Someone still owes the customer something: a payment or code in progress,
 * notes being handled, e-money to send, or (paid withdrawal) cash or a refund
 * after a failure.
 */
export const needsAction = (o: AbmOrder) =>
  // A customer serving themselves at the machine needs no one, unless it goes wrong.
  (OPEN.includes(o.status) && o.channel !== 'SELF') ||
  o.status === 'TO_SEND' ||
  (o.kind === 'WITHDRAWAL' &&
    !!o.operatorRef &&
    (o.status === 'EXPIRED' || o.status === 'FAILED'));
