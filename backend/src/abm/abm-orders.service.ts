import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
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
import { assertKioskAccess } from '../auth/access.js';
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
  operatorRef?: string;
}

/** The machine takes notes only; the smallest CFA franc note is 1 000 F. */
export const DEPOSIT_STEP = 1_000;

/** Codes typed wrong at one machine before it stops accepting codes for a while. */
const MAX_BAD_CODES = 5;
const BAD_CODE_WINDOW_MS = 10 * 60_000;

/**
 * Deposits and withdrawals served by the point's ABM. The agent prepares the
 * operation in the app and hands the customer a one-time code; the customer
 * types it at the machine, which takes or pays the notes. The agent handles
 * the e-money only, never the cash.
 *
 * Deposit: code → customer inserts notes → the machine reports what it counted
 * → the books move (notes into the machine, e-money out of the float) → the
 * agent sends the e-money and confirms with the operator's reference.
 * Withdrawal: the customer first sends the e-money to the agent → the agent
 * enters its reference and gets a code → the machine pays the notes → done.
 */
@Injectable()
export class AbmOrdersService {
  readonly codeMinutes = Number(process.env.ABM_CODE_MINUTES ?? 15);
  private badCodes = new Map<string, number[]>();

  constructor(
    private readonly abmStore: AbmStore,
    private readonly abm: AbmService,
    private readonly store: LedgerStore,
    private readonly audit: AuditService,
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  // ---------- agent side ----------

  async create(
    user: User,
    kioskId: string,
    dto: CreateOrderDto,
    meta?: RequestMeta,
  ) {
    const kiosk = await this.kiosk(user, kioskId);
    const again = (await this.abmStore.orders(kioskId)).find(
      (o) => o.clientId === dto.clientId,
    );
    if (again) return this.view(again, true);
    if (!kiosk.active)
      throw new UnprocessableEntityException('this point of sale is closed');

    const platform = (await this.store.listPlatforms(user.companyId)).find(
      (p) => p.code === dto.operator && p.active,
    );
    if (!platform || platform.kind !== 'MOBILE_MONEY')
      throw new UnprocessableEntityException(
        `${dto.operator} is not an active wallet platform`,
      );

    const serving = await this.abm.servingMachine(kioskId);
    if (!serving)
      throw new UnprocessableEntityException({
        message: 'no ABM can serve customers at this point right now',
        reason: await this.abm.unavailableReason(kioskId),
      });
    const machinePlatform = serving.device.platformCode;

    const type = dto.kind === 'DEPOSIT' ? 'CASH_IN' : 'CASH_OUT';
    const kyc = checkKyc(this.config.kyc, type, dto.amount, dto.customer);
    if (kyc.missing.length)
      throw new UnprocessableEntityException({
        message: 'customer details missing',
        missing: kyc.missing,
      });

    const open = (await this.active(kioskId)).filter(
      (o) => o.status === 'WAITING' || o.status === 'AT_MACHINE',
    );
    if (dto.kind === 'DEPOSIT') {
      if (dto.amount % DEPOSIT_STEP)
        throw new UnprocessableEntityException(
          `the machine takes notes only: multiples of ${DEPOSIT_STEP} XOF`,
        );
      // The e-money must be there to send once the machine has the notes.
      const float = balanceOf(
        await this.store.balances(kioskId),
        floatAccount(dto.operator),
      );
      const reserved = open
        .filter((o) => o.kind === 'DEPOSIT' && o.operator === dto.operator)
        .reduce((s, o) => s + o.amount, 0);
      if (float - reserved < dto.amount)
        throw new UnprocessableEntityException(
          `insufficient balance in ${floatAccount(dto.operator)}`,
        );
    } else {
      if (!dto.operatorRef)
        throw new UnprocessableEntityException({
          message: 'customer details missing',
          missing: ['operatorRef'],
        });
      await this.assertNewRef(kioskId, dto.operatorRef);
      if (dto.amount % serving.smallestNote)
        throw new UnprocessableEntityException(
          `the machine pays multiples of ${serving.smallestNote} XOF`,
        );
      const reserved = open
        .filter((o) => o.kind === 'WITHDRAWAL')
        .reduce((s, o) => s + o.amount, 0);
      if (serving.cash - reserved < dto.amount)
        throw new UnprocessableEntityException(
          'the machine does not hold enough cash for this withdrawal',
        );
    }

    const code = await this.uniqueCode(kioskId);
    const now = new Date();
    const order = await this.abmStore.addOrder({
      clientId: dto.clientId,
      companyId: user.companyId,
      kioskId,
      kind: dto.kind,
      operator: dto.operator,
      machinePlatform,
      amount: dto.amount,
      codeHash: orderCodeHash(kioskId, code),
      sealedCode: sealKey(code),
      status: 'WAITING',
      customer: dto.customer,
      operatorRef: dto.operatorRef,
      createdBy: user.id,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: new Date(
        now.getTime() + this.codeMinutes * 60_000,
      ).toISOString(),
      codesIssued: 1,
    });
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
   * Cancels a code that was not used. For a withdrawal the customer's e-money
   * is with the agent, who must send it back: the app says so.
   */
  async cancel(user: User, kioskId: string, id: string, meta?: RequestMeta) {
    const o = await this.order(user, kioskId, id);
    if (!['WAITING', 'EXPIRED', 'FAILED'].includes(o.status))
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

  /** Withdrawal whose code expired or failed: a new code for the same customer. */
  async reissue(user: User, kioskId: string, id: string) {
    const o = await this.order(user, kioskId, id);
    if (o.kind !== 'WITHDRAWAL' || !['EXPIRED', 'FAILED'].includes(o.status))
      throw new ConflictException('only an unpaid withdrawal gets a new code');
    if (!(await this.abm.servingMachine(kioskId)))
      throw new UnprocessableEntityException({
        message: 'no ABM can serve customers at this point right now',
        reason: await this.abm.unavailableReason(kioskId),
      });
    const code = await this.uniqueCode(kioskId);
    const now = new Date();
    return this.view(
      await this.abmStore.updateOrder(o.id, {
        status: 'WAITING',
        codeHash: orderCodeHash(kioskId, code),
        sealedCode: sealKey(code),
        message: undefined,
        deviceId: undefined,
        updatedAt: now.toISOString(),
        expiresAt: new Date(
          now.getTime() + this.codeMinutes * 60_000,
        ).toISOString(),
        codesIssued: o.codesIssued + 1,
      }),
      true,
    );
  }

  // ---------- machine side ----------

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
    const wallet = (await this.store.listPlatforms(o.companyId)).find(
      (p) => p.code === o.operator,
    );
    return {
      id: o.id,
      kind: o.kind,
      amount: o.amount,
      wallet: wallet?.name ?? o.operator,
    };
  }

  /**
   * The machine finished: for a deposit, `amount` is what it counted (at most
   * the amount asked); for a withdrawal, what it paid (the full amount).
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
          : 'a deposit cannot exceed the amount asked',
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
      // The agent who served the customer is accountable; the machine is in the timeline.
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
    await this.abmStore.updateOrder(o.id, {
      status: o.kind === 'DEPOSIT' ? 'TO_SEND' : 'DONE',
      cashAmount: amount,
      updatedAt: at,
    });
    await this.abmStore.addEvent({
      deviceId: device.id,
      at,
      kind: o.kind === 'DEPOSIT' ? 'CODE_DEPOSIT' : 'CODE_WITHDRAWAL',
      amount,
    });
    return { ok: true, status: o.kind === 'DEPOSIT' ? 'TO_SEND' : 'DONE' };
  }

  /** Demo simulator: the code of a waiting order, as the customer would type it. */
  codeOf(o: AbmOrder) {
    return openKey(o.sealedCode);
  }

  // ---------- helpers ----------

  /** The point's orders, with codes past their time marked EXPIRED. */
  async active(kioskId: string, now = new Date()) {
    const out = [];
    for (const o of await this.abmStore.orders(kioskId)) {
      if (o.status === 'WAITING' && o.expiresAt < now.toISOString())
        out.push(
          await this.abmStore.updateOrder(o.id, {
            status: 'EXPIRED',
            updatedAt: now.toISOString(),
          }),
        );
      else out.push(o);
    }
    return out;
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
    await this.active(kioskId);
    const o = await this.abmStore.getOrder(id);
    if (!o || o.kioskId !== kioskId)
      throw new NotFoundException('operation not found');
    return o;
  }

  view(o: AbmOrder, withCode = false) {
    return {
      id: o.id,
      clientId: o.clientId,
      kind: o.kind,
      operator: o.operator,
      amount: o.amount,
      cashAmount: o.cashAmount ?? null,
      status: o.status,
      needsAction: needsAction(o),
      code: withCode && o.status === 'WAITING' ? openKey(o.sealedCode) : null,
      expiresAt: o.expiresAt,
      customerPhone: o.customer?.phone ?? null,
      operatorRef: o.operatorRef ?? null,
      sentRef: o.sentRef ?? null,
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
 * Someone still owes the customer something: a code to use, notes being
 * handled, e-money to send, or (withdrawal) cash or a refund after a failure.
 */
export const needsAction = (o: AbmOrder) =>
  o.status === 'WAITING' ||
  o.status === 'AT_MACHINE' ||
  o.status === 'TO_SEND' ||
  (o.kind === 'WITHDRAWAL' &&
    (o.status === 'EXPIRED' || o.status === 'FAILED'));
