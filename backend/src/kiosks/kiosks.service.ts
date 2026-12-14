import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { BUSINESS_CONFIG } from '../config.js';
import type { BusinessConfig } from '../config.js';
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
import { LedgerStore, StoredOperation } from '../store/ledger-store.js';
import { CreateKioskDto } from './schemas.js';

export type RecordResult =
  | { status: 'recorded'; operation: StoredOperation }
  | { status: 'duplicate'; operation: StoredOperation };

@Injectable()
export class KiosksService {
  constructor(
    private readonly store: LedgerStore,
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  createKiosk(dto: CreateKioskDto) {
    return this.store.createKiosk(dto);
  }

  listKiosks(ownerId?: string) {
    return this.store.listKiosks(ownerId);
  }

  async summary(kioskId: string) {
    await this.kiosk(kioskId);
    const balances = await this.store.balances(kioskId);
    return { balances, alerts: lowFloatAlerts(balances, this.config.lowFloat) };
  }

  /**
   * Records one counter operation. Idempotent on `clientId`, so an offline
   * device can resend its queue safely.
   */
  async record(kioskId: string, input: OperationInput): Promise<RecordResult> {
    await this.kiosk(kioskId);
    const existing = await this.store.findOperation(kioskId, input.clientId);
    if (existing) return { status: 'duplicate', operation: existing };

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
  async sync(kioskId: string, ops: OperationInput[]) {
    const results = [];
    for (const op of [...ops].sort((a, b) =>
      a.occurredAt.localeCompare(b.occurredAt),
    )) {
      try {
        const r = await this.record(kioskId, op);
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
    kioskId: string,
    counted: Partial<Record<AssetAccount, number>>,
    post: boolean,
  ) {
    await this.kiosk(kioskId);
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

  async dailyReport(kioskId: string, day: string) {
    await this.kiosk(kioskId);
    const from = `${day}T00:00:00Z`;
    const to = new Date(Date.parse(from) + 864e5).toISOString();
    const ops = await this.store.listOperations(kioskId, from, to);
    const byOperator: Record<
      string,
      { count: number; cashIn: number; cashOut: number; commission: number }
    > = {};
    for (const o of ops) {
      const key = o.operator ?? 'CASH';
      const row = (byOperator[key] ??= {
        count: 0,
        cashIn: 0,
        cashOut: 0,
        commission: 0,
      });
      row.count += 1;
      if (o.type === 'CASH_IN') row.cashIn += o.amount;
      if (o.type === 'CASH_OUT') row.cashOut += o.amount;
      row.commission += o.commissionEstimate;
    }
    return { day, operations: ops.length, byOperator };
  }

  private async kiosk(id: string) {
    const k = await this.store.getKiosk(id);
    if (!k) throw new NotFoundException(`kiosk ${id} not found`);
    return k;
  }
}
