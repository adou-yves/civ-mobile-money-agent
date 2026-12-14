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
import { AssetAccount, OperationInput } from '../domain/types.js';
import {
  Kiosk,
  LedgerStore,
  StoredOperation,
  User,
} from '../store/ledger-store.js';
import { CreateKioskDto, OperationDto } from './schemas.js';

export type RecordResult =
  | { status: 'recorded'; operation: StoredOperation }
  | { status: 'duplicate'; operation: StoredOperation };

export interface DayTotals {
  operations: number;
  cashIn: number;
  cashOut: number;
  commission: number;
}

export const emptyTotals = (): DayTotals => ({
  operations: 0,
  cashIn: 0,
  cashOut: 0,
  commission: 0,
});

@Injectable()
export class KiosksService {
  constructor(
    private readonly store: LedgerStore,
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  async createKiosk(user: User, dto: CreateKioskDto) {
    assertRole(user, 'ADMIN');
    const existing = await this.store.listKiosks(user.companyId);
    if (existing.some((k) => k.code === dto.code)) {
      throw new ConflictException(
        `point of sale code ${dto.code} already exists`,
      );
    }
    return this.store.createKiosk({ ...dto, companyId: user.companyId });
  }

  async listKiosks(user: User) {
    return (await this.store.listKiosks(user.companyId)).filter((k) =>
      canAccessKiosk(user, k),
    );
  }

  async summary(user: User, kioskId: string) {
    const kiosk = await this.kiosk(user, kioskId);
    const balances = await this.store.balances(kioskId);
    return {
      kiosk,
      balances,
      alerts: lowFloatAlerts(balances, this.config.lowFloat),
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
  ): Promise<RecordResult> {
    await this.kiosk(user, kioskId);
    const input: OperationInput = { ...dto, recordedBy: user.id };
    const existing = await this.store.findOperation(kioskId, input.clientId);
    if (existing) return { status: 'duplicate', operation: existing };

    if (
      input.type === 'CAPITAL_DEPOSIT' ||
      input.type === 'CAPITAL_WITHDRAWAL'
    ) {
      assertRole(user, 'ADMIN', 'SUPERVISOR');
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
    return { status: 'recorded', operation };
  }

  /** Applies a device's offline queue in order; one failure does not stop the rest. */
  async sync(user: User, kioskId: string, ops: OperationDto[]) {
    await this.kiosk(user, kioskId);
    const results = [];
    for (const op of [...ops].sort((a, b) =>
      a.occurredAt.localeCompare(b.occurredAt),
    )) {
      try {
        const r = await this.record(user, kioskId, op);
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
    return { ...result, posted: post && result.adjustments.length > 0 };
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
        recordedByName: users.get(o.recordedBy) ?? o.recordedBy,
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

export function dayRange(day: string): [string, string] {
  const from = `${day}T00:00:00.000Z`; // Côte d'Ivoire is UTC+0 all year.
  return [from, new Date(Date.parse(from) + 864e5).toISOString()];
}

export function addToTotals(t: DayTotals, o: StoredOperation): void {
  t.operations += 1;
  if (o.type === 'CASH_IN') t.cashIn += o.amount;
  if (o.type === 'CASH_OUT') t.cashOut += o.amount;
  t.commission += o.commissionEstimate;
}
