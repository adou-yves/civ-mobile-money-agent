import {
  BadRequestException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { BUSINESS_CONFIG } from '../config.js';
import type { BusinessConfig } from '../config.js';
import { assertRole } from '../auth/access.js';
import { AuditService } from '../auth/audit.service.js';
import type { RequestMeta } from '../auth/audit.service.js';
import { lowFloatAlerts } from '../domain/float-alerts.js';
import { insufficientFunds } from '../domain/ledger.js';
import { AssetAccount, Posting, assetAccounts } from '../domain/types.js';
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

/** Head-office views and actions across the whole network of points. */
@Injectable()
export class NetworkService {
  constructor(
    private readonly store: LedgerStore,
    private readonly kiosks: KiosksService,
    private readonly audit: AuditService,
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  /** No cash drawer under the no-cash policy: no low-cash alert for it. */
  private get lowThresholds() {
    if (this.config.cashPolicy !== 'none') return this.config.lowFloat;
    const { CASH: _cash, ...rest } = this.config.lowFloat;
    return rest;
  }

  /**
   * One screen for head office: every point of sale with its balances, alerts
   * and the day's activity, plus totals for the network, per platform and per region.
   */
  async dashboard(user: User, day: string) {
    assertRole(user, 'ADMIN');
    const [from, to] = dayRange(day);
    const platforms = (await this.store.listPlatforms(user.companyId)).filter(
      (p) => p.active,
    );
    const accounts = assetAccounts(platforms);
    const all = await this.kiosks.listKiosks(user);
    const open = all.filter((k) => k.active);
    const holdings = Object.fromEntries(accounts.map((a) => [a, 0])) as Record<
      string,
      number
    >;
    const byOperator = Object.fromEntries(
      platforms.map((p) => [p.code, emptyTotals()]),
    ) as Record<string, DayTotals>;
    const byRegion: Record<string, DayTotals & { points: number }> = {};
    const byCommune: Record<string, DayTotals & { points: number }> = {};
    const total = emptyTotals();
    const points = [];

    for (const k of open) {
      const balances = await this.store.balances(k.id);
      const ops = await this.store.listOperations(k.id, from, to);
      const dayTotals = emptyTotals();
      for (const o of ops) {
        addToTotals(dayTotals, o);
        addToTotals(total, o);
        if (o.operator)
          addToTotals((byOperator[o.operator] ??= emptyTotals()), o);
      }
      for (const area of [
        (byRegion[k.region] ??= { ...emptyTotals(), points: 0 }),
        (byCommune[k.commune] ??= { ...emptyTotals(), points: 0 }),
      ]) {
        area.points += 1;
        area.operations += dayTotals.operations;
        area.cashIn += dayTotals.cashIn;
        area.cashOut += dayTotals.cashOut;
        area.abmDispensed += dayTotals.abmDispensed;
        area.viaMachine += dayTotals.viaMachine;
        area.commission += dayTotals.commission;
      }
      for (const a of accounts) holdings[a] += balances[a] ?? 0;
      points.push({
        kiosk: k,
        balances: Object.fromEntries(
          accounts.map((a) => [a, balances[a] ?? 0]),
        ),
        alerts: lowFloatAlerts(balances, this.lowThresholds),
        day: dayTotals,
        lastOperationAt:
          ops
            .map((o) => o.occurredAt)
            .sort()
            .at(-1) ?? null,
      });
    }

    return {
      day,
      platforms,
      points,
      closedPoints: all.filter((k) => !k.active),
      holdings,
      total,
      byOperator,
      byRegion,
      byCommune,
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
   * Moves cash, e-money float or ABM cash from one point of sale to another,
   * e.g. rebalancing Orange float from a quiet kiosk to a busy one. Both ledgers
   * record it against CAPITAL, so company-wide holdings do not change.
   */
  async transfer(user: User, dto: TransferDto, meta?: RequestMeta) {
    assertRole(user, 'ADMIN');
    if (dto.fromKioskId === dto.toKioskId)
      throw new BadRequestException('choose two different points');
    const existing = await this.store.findTransfer(
      user.companyId,
      dto.clientId,
    );
    if (existing) return { status: 'duplicate', transfer: existing };
    const from = await this.kiosks.kiosk(user, dto.fromKioskId);
    const to = await this.kiosks.kiosk(user, dto.toKioskId);
    if (!from.active || !to.active)
      throw new UnprocessableEntityException('this point of sale is closed');
    const platforms = (await this.store.listPlatforms(user.companyId)).filter(
      (p) => p.active,
    );
    if (!assetAccounts(platforms).includes(dto.account)) {
      throw new UnprocessableEntityException(
        `unknown or inactive account ${dto.account}`,
      );
    }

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
    await this.audit.log(
      user,
      'TRANSFER',
      `${from.code} → ${to.code}`,
      { account: dto.account, amount: dto.amount },
      meta,
    );
    return { status: 'recorded', transfer };
  }

  async transfers(user: User, day: string) {
    assertRole(user, 'ADMIN');
    const [from, to] = dayRange(day);
    return this.store.listTransfers(user.companyId, from, to);
  }
}
