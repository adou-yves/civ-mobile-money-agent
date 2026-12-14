import {
  BadRequestException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { BUSINESS_CONFIG } from '../config.js';
import type { BusinessConfig } from '../config.js';
import { assertRole } from '../auth/access.js';
import { lowFloatAlerts } from '../domain/float-alerts.js';
import { insufficientFunds } from '../domain/ledger.js';
import {
  ASSET_ACCOUNTS,
  AssetAccount,
  OPERATORS,
  Posting,
} from '../domain/types.js';
import {
  KiosksService,
  addToTotals,
  dayRange,
  emptyTotals,
} from '../kiosks/kiosks.service.js';
import type { DayTotals } from '../kiosks/kiosks.service.js';
import { LedgerStore } from '../store/ledger-store.js';
import type { Transfer, User } from '../store/ledger-store.js';

export interface TransferDto {
  clientId: string;
  fromKioskId: string;
  toKioskId: string;
  account: AssetAccount;
  amount: number;
  note?: string;
}

@Injectable()
export class NetworkService {
  constructor(
    private readonly store: LedgerStore,
    private readonly kiosks: KiosksService,
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  /**
   * One screen for head office or a regional supervisor: every visible point
   * of sale with its balances, alerts and the day's activity, plus totals for
   * the network, per operator and per region.
   */
  async dashboard(user: User, day: string) {
    assertRole(user, 'ADMIN', 'SUPERVISOR');
    const [from, to] = dayRange(day);
    const visible = await this.kiosks.listKiosks(user);
    const holdings = Object.fromEntries(
      ASSET_ACCOUNTS.map((a) => [a, 0]),
    ) as Record<AssetAccount, number>;
    const byOperator = Object.fromEntries(
      OPERATORS.map((o) => [o, emptyTotals()]),
    ) as Record<string, DayTotals>;
    const byRegion: Record<string, DayTotals & { points: number }> = {};
    const total = emptyTotals();
    const points = [];

    for (const k of visible) {
      const balances = await this.store.balances(k.id);
      const ops = await this.store.listOperations(k.id, from, to);
      const day = emptyTotals();
      for (const o of ops) {
        addToTotals(day, o);
        addToTotals(total, o);
        if (o.operator) addToTotals(byOperator[o.operator], o);
      }
      const region = (byRegion[k.region] ??= { ...emptyTotals(), points: 0 });
      region.points += 1;
      region.operations += day.operations;
      region.cashIn += day.cashIn;
      region.cashOut += day.cashOut;
      region.commission += day.commission;
      for (const a of ASSET_ACCOUNTS) holdings[a] += balances[a];
      const lastOperationAt =
        ops
          .map((o) => o.occurredAt)
          .sort()
          .at(-1) ?? null;
      points.push({
        kiosk: k,
        balances: Object.fromEntries(
          ASSET_ACCOUNTS.map((a) => [a, balances[a]]),
        ),
        alerts: lowFloatAlerts(balances, this.config.lowFloat),
        day,
        lastOperationAt,
      });
    }

    return {
      day,
      scope: user.role === 'ADMIN' ? 'COMPANY' : user.regions,
      points,
      holdings,
      total,
      byOperator,
      byRegion,
      alerts: points.flatMap((p) =>
        p.alerts.map((a) => ({
          kioskId: p.kiosk.id,
          code: p.kiosk.code,
          ...a,
        })),
      ),
      inactivePoints: points
        .filter((p) => p.day.operations === 0)
        .map((p) => p.kiosk.code),
    };
  }

  /**
   * Moves cash or e-money float from one point of sale to another, e.g. a
   * supervisor rebalancing Orange float from a quiet kiosk to a busy one.
   * Both ledgers record it against CAPITAL, so company-wide holdings do not change.
   */
  async transfer(user: User, dto: TransferDto) {
    assertRole(user, 'ADMIN', 'SUPERVISOR');
    if (dto.fromKioskId === dto.toKioskId)
      throw new BadRequestException('choose two different points');
    const existing = await this.store.findTransfer(
      user.companyId,
      dto.clientId,
    );
    if (existing) return { status: 'duplicate', transfer: existing };
    await this.kiosks.kiosk(user, dto.fromKioskId);
    await this.kiosks.kiosk(user, dto.toKioskId);

    const out: Posting[] = [
      { account: dto.account, amount: -dto.amount },
      { account: 'CAPITAL', amount: dto.amount },
    ];
    const into: Posting[] = [
      { account: dto.account, amount: dto.amount },
      { account: 'CAPITAL', amount: -dto.amount },
    ];
    const short = insufficientFunds(
      await this.store.balances(dto.fromKioskId),
      out,
    );
    if (short)
      throw new UnprocessableEntityException(
        `insufficient balance in ${short}`,
      );

    const transfer: Transfer = {
      ...dto,
      companyId: user.companyId,
      requestedBy: user.id,
      createdAt: new Date().toISOString(),
    };
    await this.store.recordTransfer(transfer, out, into);
    return { status: 'recorded', transfer };
  }

  async transfers(user: User, day: string) {
    assertRole(user, 'ADMIN', 'SUPERVISOR');
    const visible = new Set(
      (await this.kiosks.listKiosks(user)).map((k) => k.id),
    );
    const [from, to] = dayRange(day);
    return (await this.store.listTransfers(user.companyId, from, to)).filter(
      (t) => visible.has(t.fromKioskId) || visible.has(t.toKioskId),
    );
  }
}
