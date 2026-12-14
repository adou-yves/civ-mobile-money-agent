import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import type { AbmReport, Cassette } from './abm-health.js';
import { cashInMachine } from './abm-health.js';
import { balanceOf } from '../domain/ledger.js';
import { machineAccount } from '../domain/types.js';
import { LedgerStore } from '../store/ledger-store.js';
import { AbmService } from './abm.service.js';
import { AbmStore } from './abm-store.js';
import { AbmOrdersService } from './abm-orders.service.js';

/**
 * Splits a cash amount into 10 000, 5 000 and 1 000 F notes, about 60 % in
 * 10 000s (deposited notes are recycled into the same cassettes).
 */
export function fillCassettes(amount: number): Cassette[] {
  const tens = Math.floor((amount * 0.6) / 10_000);
  const fives = Math.floor((amount - tens * 10_000) / 5_000);
  const ones = Math.round((amount - tens * 10_000 - fives * 5_000) / 1_000);
  return [
    { position: 1, denomination: 10_000, count: tens },
    { position: 2, denomination: 5_000, count: fives },
    { position: 3, denomination: 1_000, count: ones },
  ];
}

/** Pays `amount` with the largest notes available; null if the machine cannot. */
export function payOut(
  cassettes: Cassette[],
  amount: number,
): Cassette[] | null {
  let left = amount;
  const next = cassettes.map((c) => ({ ...c }));
  for (const c of [...next].sort((a, b) => b.denomination - a.denomination)) {
    const n = Math.min(c.count, Math.floor(left / c.denomination));
    c.count -= n;
    left -= n * c.denomination;
  }
  return left === 0 ? next : null;
}

/**
 * Demo only (DEMO_SEED=true): plays the machines' gateways inside the API, so
 * the screens stay live without hardware. It goes through the same service as
 * the signed HTTP gateway; tools/abm-sim/sim.mjs does the same over HTTP.
 */
@Injectable()
export class AbmSimulator implements OnApplicationShutdown {
  private readonly log = new Logger('AbmSimulator');
  private timer?: NodeJS.Timeout;
  private seed = 7;

  constructor(
    private readonly abm: AbmService,
    private readonly store: AbmStore,
    private readonly ledger: LedgerStore,
    private readonly orders: AbmOrdersService,
  ) {}

  /** Seconds a demo customer takes to walk from the counter to the machine. */
  readonly customerDelayMs =
    Number(process.env.ABM_SIM_CUSTOMER_SECONDS ?? 10) * 1000;

  private rand() {
    this.seed = (this.seed * 1_103_515_245 + 12_345) % 2 ** 31;
    return this.seed / 2 ** 31;
  }

  start(companyId: string, everyMs = 30_000) {
    this.timer = setInterval(() => void this.tick(companyId), everyMs);
    this.timer.unref();
    this.log.log(`Simulating the demo ABMs every ${everyMs / 1000} s`);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async tick(companyId: string, now = new Date()) {
    for (const d of await this.store.list(companyId)) {
      if (!d.enabled || !d.report) continue;
      const report: AbmReport = structuredClone(d.report);
      // Customers with an agent's code use the machine.
      if (report.state === 'IN_SERVICE' && !report.faults.length) {
        for (const o of await this.orders.active(d.kioskId, now)) {
          if (
            o.status !== 'WAITING' ||
            o.machinePlatform !== d.platformCode ||
            now.getTime() - Date.parse(o.updatedAt) < this.customerDelayMs
          )
            continue;
          const job = await this.orders.redeem(d, this.orders.codeOf(o), now);
          if (job.kind === 'WITHDRAWAL') report.dispensedCounter += job.amount;
          await this.orders.complete(d, job.id, { ok: true }, now);
        }
      }
      // Staff loaded or unloaded the machine (recorded in the app): the cassettes follow.
      const expected = balanceOf(
        await this.ledger.balances(d.kioskId),
        machineAccount(d.platformCode),
      );
      if (expected !== cashInMachine(report.cassettes))
        report.cassettes = fillCassettes(Math.max(expected, 0));
      if (report.state === 'IN_SERVICE' && this.rand() < 0.25) {
        const amount = [10_000, 20_000, 25_000, 50_000, 100_000][
          Math.floor(this.rand() * 5)
        ];
        const after = payOut(report.cassettes, amount);
        if (after) {
          report.cassettes = after;
          report.dispensedCounter += amount;
        }
      }
      const res = await this.abm.heartbeat(d, report, now);
      for (const c of res.commands) {
        const fresh = (await this.store.get(d.id))!;
        const r = structuredClone(fresh.report!);
        if (c.type === 'OUT_OF_SERVICE' && r.state !== 'FAULT')
          r.state = 'OUT_OF_SERVICE';
        if (c.type === 'IN_SERVICE' && r.state !== 'FAULT')
          r.state = 'IN_SERVICE';
        await this.abm.acknowledge(
          fresh,
          c.id,
          r.state !== 'FAULT' || c.type === 'SEND_STATUS',
          r.state === 'FAULT' && c.type !== 'SEND_STATUS'
            ? 'machine en panne'
            : undefined,
        );
        await this.abm.heartbeat(fresh, r, now);
      }
    }
  }
}
