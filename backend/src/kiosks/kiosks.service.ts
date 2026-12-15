import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { BUSINESS_CONFIG } from '../config.js';
import type { BusinessConfig } from '../config.js';
import {
  assertKioskAccess,
  assertRole,
  canAccessKiosk,
} from '../auth/access.js';
import { AuditService } from '../auth/audit.service.js';
import { estimateCommission } from '../domain/commission.js';
import { lowFloatAlerts } from '../domain/float-alerts.js';
import { checkKyc } from '../domain/kyc.js';
import {
  LedgerError,
  assertBalanced,
  insufficientFunds,
  postingsFor,
} from '../domain/ledger.js';
import { reconcile } from '../domain/reconciliation.js';
import {
  AssetAccount,
  OperationInput,
  TYPES_BY_KIND,
  assetAccounts,
} from '../domain/types.js';
import {
  Kiosk,
  LedgerStore,
  StoredOperation,
  User,
} from '../store/ledger-store.js';
import { CreateKioskDto, OperationDto, UpdateKioskDto } from './schemas.js';
import { dayRange } from './day.js';
import { AbmService, DEVICE_ACTOR } from '../abm/abm.service.js';

type Meta = { ip?: string };

export type RecordResult =
  | { status: 'recorded'; operation: StoredOperation }
  | { status: 'duplicate'; operation: StoredOperation };

export interface DayTotals {
  operations: number;
  cashIn: number;
  cashOut: number;
  /** Cash paid out by ABMs to bank-card holders. */
  abmDispensed: number;
  /** Deposits and withdrawals served by the machine with an agent's code (part of cashIn / cashOut). */
  viaMachine: number;
  commission: number;
}

export const emptyTotals = (): DayTotals => ({
  operations: 0,
  cashIn: 0,
  cashOut: 0,
  abmDispensed: 0,
  viaMachine: 0,
  commission: 0,
});

@Injectable()
export class KiosksService {
  constructor(
    private readonly store: LedgerStore,
    private readonly audit: AuditService,
    private readonly abm: AbmService,
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  /** No cash drawer under the no-cash policy: no low-cash alert for it. */
  private get lowThresholds() {
    if (this.config.cashPolicy !== 'none') return this.config.lowFloat;
    const { CASH: _cash, ...rest } = this.config.lowFloat;
    return rest;
  }

  async createKiosk(user: User, dto: CreateKioskDto, meta?: Meta) {
    assertRole(user, 'ADMIN');
    const existing = await this.store.listKiosks(user.companyId);
    if (existing.some((k) => k.code === dto.code)) {
      throw new ConflictException(
        `point of sale code ${dto.code} already exists`,
      );
    }
    const k = await this.store.createKiosk({
      ...dto,
      companyId: user.companyId,
      active: true,
    });
    await this.audit.log(user, 'POINT_CREATED', k.code, dto, meta);
    return k;
  }

  /** Head office edits a point (name, code, region, commune) or closes / reopens it. */
  async updateKiosk(user: User, id: string, dto: UpdateKioskDto, meta?: Meta) {
    assertRole(user, 'ADMIN');
    const before = await this.kiosk(user, id);
    if (dto.code && dto.code !== before.code) {
      const clash = (await this.store.listKiosks(user.companyId)).some(
        (k) => k.code === dto.code,
      );
      if (clash)
        throw new ConflictException(
          `point of sale code ${dto.code} already exists`,
        );
    }
    const k = await this.store.updateKiosk(id, dto);
    const action =
      dto.active === false
        ? 'POINT_CLOSED'
        : dto.active === true && !before.active
          ? 'POINT_REOPENED'
          : 'POINT_UPDATED';
    await this.audit.log(user, action, k.code, dto, meta);
    return k;
  }

  /** Admin: every point, open or closed. Agent: their open points only. */
  async listKiosks(user: User) {
    return (await this.store.listKiosks(user.companyId)).filter(
      (k) => canAccessKiosk(user, k) && (user.role === 'ADMIN' || k.active),
    );
  }

  /** The company's platforms; agents only see active ones. */
  async platforms(user: User) {
    return (await this.store.listPlatforms(user.companyId)).filter(
      (p) => p.active || user.role === 'ADMIN',
    );
  }

  async summary(user: User, kioskId: string) {
    const kiosk = await this.kiosk(user, kioskId);
    const all = await this.store.balances(kioskId);
    const active = (await this.store.listPlatforms(user.companyId)).filter(
      (p) => p.active,
    );
    const balances = Object.fromEntries(
      assetAccounts(active).map((a) => [a, all[a] ?? 0]),
    );
    const serving = await this.abm.servingMachine(kioskId);
    return {
      kiosk,
      balances,
      alerts: lowFloatAlerts(all, this.lowThresholds),
      /** Whether customers' notes go through the point's ABM right now. */
      machine: {
        serving: !!serving,
        reason: serving ? null : await this.abm.unavailableReason(kioskId),
        platform: serving?.device.platformCode ?? null,
        cash: serving?.cash ?? null,
        smallestNote: serving?.smallestNote ?? null,
        machineFirst: this.config.machineFirst,
        cashPolicy: this.config.cashPolicy,
        /** Where to send customers when this point's machine cannot serve. */
        alternatives: serving
          ? []
          : await this.abm.servingElsewhere(kiosk.companyId, kioskId),
      },
    };
  }

  /**
   * Records one counter operation. Idempotent on `clientId`, so an offline
   * device can resend its queue safely. The signed-in user is the recorder.
   */
  async record(
    user: User,
    kioskId: string,
    dto: OperationDto,
    meta?: Meta,
    /** Offline queue: under the fallback policy the cash already changed hands, so the machine rule is not applied. */
    opts: { offline?: boolean } = {},
  ): Promise<RecordResult> {
    const kiosk = await this.kiosk(user, kioskId);
    const input: OperationInput = { ...dto, recordedBy: user.id };
    const existing = await this.store.findOperation(kioskId, input.clientId);
    if (existing) return { status: 'duplicate', operation: existing };

    if (!kiosk.active)
      throw new UnprocessableEntityException('this point of sale is closed');
    if (
      input.type === 'CAPITAL_DEPOSIT' ||
      input.type === 'CAPITAL_WITHDRAWAL' ||
      input.type === 'ABM_REPLENISH' ||
      input.type === 'ABM_COLLECT'
    ) {
      assertRole(user, 'ADMIN');
    }
    if (input.operator) {
      const platform = (await this.store.listPlatforms(user.companyId)).find(
        (p) => p.code === input.operator && p.active,
      );
      if (!platform)
        throw new UnprocessableEntityException(
          `platform ${input.operator} is not active`,
        );
      if (!TYPES_BY_KIND[platform.kind].includes(input.type)) {
        throw new UnprocessableEntityException(
          `${input.type} does not apply to ${platform.name}`,
        );
      }
    } else if (
      input.type !== 'CAPITAL_DEPOSIT' &&
      input.type !== 'CAPITAL_WITHDRAWAL'
    ) {
      throw new UnprocessableEntityException(
        `${input.type} requires a platform`,
      );
    }

    if (
      input.type === 'ABM_DISPENSED' &&
      input.operator &&
      (await this.abm.isConnected(kioskId, input.operator))
    ) {
      throw new UnprocessableEntityException(
        'this ABM is connected: its withdrawals are recorded automatically',
      );
    }

    if (
      this.config.cashPolicy === 'none' &&
      (input.type === 'ABM_LOAD' || input.type === 'ABM_UNLOAD')
    )
      // No cash drawer at the point: the cash-in-transit company loads and
      // empties the machines for head office (ABM_REPLENISH / ABM_COLLECT).
      throw new UnprocessableEntityException({
        message:
          'nobody at the point handles cash: head office replenishes and collects the GAB',
        code: 'NO_CASH',
      });

    if (input.type === 'CASH_IN' || input.type === 'CASH_OUT') {
      if (this.config.cashPolicy === 'none') {
        // Nobody at the point handles customers' notes: the GABs do.
        const here = await this.abm.servingMachine(kioskId);
        throw new UnprocessableEntityException({
          message: here
            ? "agents do not handle cash: give the customer a code for this point's GAB"
            : 'agents do not handle cash: send the customer to a working GAB',
          code: 'NO_CASH',
          machineHere: !!here,
          alternatives: here
            ? []
            : await this.abm.servingElsewhere(kiosk.companyId, kioskId),
        });
      }
      if (this.config.cashPolicy === 'fallback' && !opts.offline) {
        // The agent handles cash only when the point's machine cannot serve.
        const m = await this.abm.servingMachine(kioskId);
        const canServe =
          m &&
          (input.type === 'CASH_IN' ||
            (m.cash >= input.amount && input.amount % m.smallestNote === 0));
        if (canServe)
          throw new UnprocessableEntityException({
            message:
              'the ABM at this point serves this operation: give the customer a code',
            code: 'USE_ABM',
          });
      }
    }

    if (input.operatorRef) {
      const sameRef = await this.store.findByOperatorRef(
        kioskId,
        input.operatorRef,
      );
      if (sameRef) {
        throw new ConflictException(
          `operator reference ${input.operatorRef} already recorded`,
        );
      }
    }

    const kyc = checkKyc(
      this.config.kyc,
      input.type,
      input.amount,
      input.customer,
    );
    if (kyc.missing.length) {
      throw new UnprocessableEntityException({
        message: 'customer details missing',
        missing: kyc.missing,
      });
    }

    let postings;
    try {
      postings = postingsFor(input);
      assertBalanced(postings);
    } catch (e) {
      if (e instanceof LedgerError)
        throw new UnprocessableEntityException(e.message);
      throw e;
    }

    const short = insufficientFunds(
      await this.store.balances(kioskId),
      postings,
    );
    if (short)
      throw new UnprocessableEntityException(
        `insufficient balance in ${short}`,
      );

    const operation: StoredOperation = {
      ...input,
      kioskId,
      kycRequired: kyc.required,
      commissionEstimate: estimateCommission(
        this.config.commissions,
        input.operator,
        input.type,
        input.amount,
      ),
    };
    await this.store.recordOperation(operation, postings);
    if (input.type.startsWith('CAPITAL') || kyc.required) {
      await this.audit.log(
        user,
        `OPERATION_${input.type}`,
        kioskId,
        { amount: input.amount, operator: input.operator },
        meta,
      );
    }
    return { status: 'recorded', operation };
  }

  /** Applies a device's offline queue in order; one failure does not stop the rest. */
  async sync(user: User, kioskId: string, ops: OperationDto[], meta?: Meta) {
    await this.kiosk(user, kioskId);
    const results = [];
    for (const op of [...ops].sort((a, b) =>
      a.occurredAt.localeCompare(b.occurredAt),
    )) {
      try {
        const r = await this.record(user, kioskId, op, meta, {
          offline: true,
        });
        results.push({ clientId: op.clientId, status: r.status });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        results.push({
          clientId: op.clientId,
          status: 'rejected',
          error: message,
        });
      }
    }
    return { results };
  }

  async reconcile(
    user: User,
    kioskId: string,
    counted: Partial<Record<AssetAccount, number>>,
    post: boolean,
    meta?: Meta,
  ) {
    await this.kiosk(user, kioskId);
    const result = reconcile(await this.store.balances(kioskId), counted);
    if (post && result.adjustments.length) {
      await this.store.postAdjustment(
        kioskId,
        result.adjustments,
        'END_OF_DAY_RECONCILIATION',
      );
    }
    if (post) {
      await this.audit.log(
        user,
        'DAY_CLOSED',
        kioskId,
        { totalVariance: result.totalVariance },
        meta,
      );
    }
    return {
      ...result,
      posted: post && result.adjustments.length > 0,
      closed: post,
    };
  }

  async operations(user: User, kioskId: string, day: string) {
    await this.kiosk(user, kioskId);
    const [from, to] = dayRange(day);
    const users = new Map(
      (await this.store.listUsers(user.companyId)).map((u) => [u.id, u.name]),
    );
    return (await this.store.listOperations(kioskId, from, to))
      .map((o) => ({
        ...o,
        recordedByName:
          users.get(o.recordedBy) ??
          (o.recordedBy.startsWith(DEVICE_ACTOR)
            ? o.type === 'CASH_IN' || o.type === 'CASH_OUT'
              ? 'client en libre-service'
              : 'GAB (automatique)'
            : o.recordedBy),
      }))
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }

  async dailyReport(user: User, kioskId: string, day: string) {
    await this.kiosk(user, kioskId);
    const [from, to] = dayRange(day);
    const ops = await this.store.listOperations(kioskId, from, to);
    const byOperator: Record<string, DayTotals> = {};
    const total = emptyTotals();
    for (const o of ops) {
      const key = o.operator ?? 'CASH';
      addToTotals((byOperator[key] ??= emptyTotals()), o);
      addToTotals(total, o);
    }
    return { day, total, byOperator };
  }

  async kiosk(user: User, id: string): Promise<Kiosk> {
    const k = await this.store.getKiosk(id);
    if (!k || k.companyId !== user.companyId)
      throw new NotFoundException(`point of sale ${id} not found`);
    assertKioskAccess(user, k);
    return k;
  }
}

export { dayRange };

export function addToTotals(t: DayTotals, o: StoredOperation): void {
  t.operations += 1;
  if (o.type === 'CASH_IN') t.cashIn += o.amount;
  if (o.type === 'CASH_OUT') t.cashOut += o.amount;
  if (o.type === 'ABM_DISPENSED') t.abmDispensed += o.amount;
  if (o.viaMachine) t.viaMachine += o.amount;
  t.commission += o.commissionEstimate;
}
