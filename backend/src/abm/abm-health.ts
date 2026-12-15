import { Xof } from '../domain/types.js';

/** What a machine reports about itself in each heartbeat. */
export const ABM_STATES = ['IN_SERVICE', 'OUT_OF_SERVICE', 'FAULT'] as const;
export type AbmReportedState = (typeof ABM_STATES)[number];

/** One note cassette: denomination in XOF and notes left. */
export interface Cassette {
  position: number;
  denomination: Xof;
  count: number;
}

export interface AbmReport {
  state: AbmReportedState;
  cassettes: Cassette[];
  /**
   * Cumulative XOF paid out since the machine's counters were last reset,
   * code withdrawals included (the server already posted those, so it only
   * posts the rest: bank-card withdrawals).
   */
  dispensedCounter: Xof;
  /** Open faults, in the machine's words (e.g. "Bourrage cassette 2"). */
  faults: string[];
  doorOpen: boolean;
}

/**
 * Health shown to head office, worst first:
 * NOT_CONNECTED never sent a heartbeat; OFFLINE silent for too long; FAULT;
 * OUT_OF_SERVICE (switched off on purpose); LOW_CASH; OK.
 */
export const ABM_HEALTH = [
  'NOT_CONNECTED',
  'OFFLINE',
  'FAULT',
  'OUT_OF_SERVICE',
  'LOW_CASH',
  'OK',
] as const;
export type AbmHealth = (typeof ABM_HEALTH)[number];

export const cashInMachine = (cassettes: Cassette[]): Xof =>
  cassettes.reduce((s, c) => s + c.denomination * c.count, 0);

export function abmHealth(
  report: AbmReport | null,
  lastSeenAt: string | null,
  now: number,
  opts: { offlineAfterMs: number; lowCash: Xof },
): AbmHealth {
  if (!report || !lastSeenAt) return 'NOT_CONNECTED';
  if (now - Date.parse(lastSeenAt) > opts.offlineAfterMs) return 'OFFLINE';
  if (report.state === 'FAULT' || report.faults.length || report.doorOpen)
    return 'FAULT';
  if (report.state === 'OUT_OF_SERVICE') return 'OUT_OF_SERVICE';
  if (cashInMachine(report.cassettes) < opts.lowCash) return 'LOW_CASH';
  return 'OK';
}

/**
 * Cash newly paid out since the last heartbeat. A counter that goes down means
 * the machine's counters were reset (after a reload): it becomes the new
 * baseline and nothing is posted.
 */
export function dispensedSince(
  previous: Xof | null,
  current: Xof,
): { amount: Xof; reset: boolean } {
  if (previous === null) return { amount: 0, reset: false };
  if (current < previous) return { amount: 0, reset: true };
  return { amount: current - previous, reset: false };
}

/** Events worth a line in the machine's timeline when a new report arrives. */
export function reportChanges(
  before: AbmReport | null,
  after: AbmReport,
): string[] {
  const out: string[] = [];
  if (!before) return ['CONNECTED'];
  if (before.state !== after.state) out.push(`STATE_${after.state}`);
  for (const f of after.faults)
    if (!before.faults.includes(f)) out.push(`FAULT:${f}`);
  for (const f of before.faults)
    if (!after.faults.includes(f)) out.push(`FAULT_CLEARED:${f}`);
  if (!before.doorOpen && after.doorOpen) out.push('DOOR_OPENED');
  if (before.doorOpen && !after.doorOpen) out.push('DOOR_CLOSED');
  return out;
}
