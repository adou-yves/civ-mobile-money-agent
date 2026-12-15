import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import type { AbmReport, Cassette } from './abm-health.js';
import { cashInMachine } from './abm-health.js';
import { balanceOf } from '../domain/ledger.js';
import { machineAccount } from '../domain/types.js';
import { LedgerStore } from '../store/ledger-store.js';
import { AbmService } from './abm.service.js';
import { AbmStore } from './abm-store.js';
import type { AbmDevice, AbmOrder } from './abm-store.js';
import { AbmOrdersService } from './abm-orders.service.js';
import { envNumber } from '../env.js';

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
    envNumber('ABM_SIM_CUSTOMER_SECONDS', 10, { min: 0, max: 600 }) * 1000;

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

  /**
   * Demo customers at the machine: those with an agent's code, those serving
   * themselves (deposit, or withdrawal paid by approval, QR or SMS code), and
   * now and then a new self-service customer.
   */
  private async customers(d: AbmDevice, report: AbmReport, now: Date) {
    const late = (o: AbmOrder) =>
      now.getTime() - Date.parse(o.updatedAt) >= this.customerDelayMs;
    for (const o of await this.orders.active(d.kioskId, now)) {
      if (o.machinePlatform !== d.platformCode) continue;
      try {
        if (o.status === 'WAITING' && late(o)) {
          const job = await this.orders.redeem(d, this.orders.codeOf(o), now);
          if (job.kind === 'WITHDRAWAL') report.dispensedCounter += job.amount;
          await this.orders.complete(d, job.id, { ok: true }, now);
        } else if (o.channel === 'SELF' && o.deviceId === d.id) {
          if (o.status === 'AWAITING_PAYMENT' && o.payment?.method === 'OTP')
            await this.orders.selfOtp(d, o.id, this.orders.demoOtp(o) ?? '');
          else if (o.status === 'AT_MACHINE' && late(o)) {
            // A depositor inserts some notes, below the limit; a withdrawal is paid in full.
            const amount =
              o.kind === 'DEPOSIT'
                ? Math.max(1, Math.floor((this.rand() * o.amount) / 5_000)) *
                  5_000
                : o.amount;
            if (o.kind === 'WITHDRAWAL') report.dispensedCounter += amount;
            await this.orders.complete(d, o.id, { ok: true, amount }, now);
          }
        }
      } catch (e) {
        this.log.warn(`demo customer at ${d.serial}: ${(e as Error).message}`);
      }
    }
    if (this.rand() < 0.3) {
      const operator = ['ORANGE', 'MTN', 'MOOV', 'WAVE'][
        Math.floor(this.rand() * 4)
      ];
      const msisdn = `07${String(Math.floor(this.rand() * 1e8)).padStart(8, '0')}`;
      const deposit = this.rand() < 0.5;
      try {
        await this.orders.selfStart(
          d,
          deposit
            ? { kind: 'DEPOSIT', operator, msisdn }
            : {
                kind: 'WITHDRAWAL',
                operator,
                // Half of them show their wallet app's QR instead of typing the number.
                ...(this.rand() < 0.5
                  ? { qr: `tel:+225${msisdn}` }
                  : { msisdn }),
                amount: [10_000, 20_000, 30_000, 50_000][
                  Math.floor(this.rand() * 4)
                ],
              },
          now,
        );
      } catch {
        // Machine short of cash or float: the customer goes to the agent.
      }
    }
  }

  async tick(companyId: string, now = new Date()) {
    for (const d of await this.store.list(companyId)) {
      if (!d.enabled || !d.report) continue;
      const report: AbmReport = structuredClone(d.report);
      if (report.state === 'IN_SERVICE' && !report.faults.length)
        await this.customers(d, report, now);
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
      // Notes paid through the HTTP gateway (tools/demo GAB screen) are in the
      // machine's counter too, as on a real machine.
      const fresh = await this.store.get(d.id);
      report.dispensedCounter = Math.max(
        report.dispensedCounter,
        fresh?.lastCounter ?? 0,
      );
      const res = await this.abm.heartbeat(fresh ?? d, report, now);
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
