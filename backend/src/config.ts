import { CommissionGrid } from './domain/commission.js';
import { LowFloatThresholds } from './domain/float-alerts.js';
import { KycPolicy } from './domain/kyc.js';

/**
 * Business settings. The values here are PLACEHOLDERS for development only:
 * commission grids and KYC thresholds come from each operator's agent contract,
 * and low-float thresholds are set by the kiosk owner. Override them through
 * environment variables (JSON) before any pilot.
 */
export interface BusinessConfig {
  commissions: CommissionGrid;
  kyc: KycPolicy;
  lowFloat: LowFloatThresholds;
  /**
   * true (default): at a point whose ABM can serve the customer, deposits and
   * withdrawals go through the machine and the agent never handles the notes;
   * counter cash is accepted only when the machine cannot serve.
   * COUNTER_CASH=allowed turns this off.
   */
  machineFirst: boolean;
  /**
   * Who may handle customers' cash at the counter:
   * none (default): never. Deposits and withdrawals go through a GAB only;
   *   when the point's machine is down, the customer is sent to a working one.
   * fallback: counter cash only when the point's machine cannot serve.
   * allowed: counter cash always accepted (no machine rule).
   */
  cashPolicy: CashPolicy;
  /**
   * agents (default): points of sale with agents, each with a GAB.
   * gab: the company operates only through GABs: customers serve themselves,
   *   head office runs the network; no agents.
   */
  edition: Edition;
  /** Customers may show their ID at the machine (scan) to go above the ID threshold alone. */
  selfIdAtMachine: boolean;
}

export const CASH_POLICIES = ['none', 'fallback', 'allowed'] as const;
export type CashPolicy = (typeof CASH_POLICIES)[number];
export type Edition = 'agents' | 'gab';

const json = <T>(name: string, fallback: T): T => {
  const raw = process.env[name];
  return raw ? (JSON.parse(raw) as T) : fallback;
};

export const BUSINESS_CONFIG = Symbol('BUSINESS_CONFIG');

export function loadBusinessConfig(): BusinessConfig {
  const edition: Edition = process.env.EDITION === 'gab' ? 'gab' : 'agents';
  const raw = process.env.COUNTER_CASH ?? 'none';
  const cashPolicy: CashPolicy =
    edition === 'gab'
      ? 'none'
      : (CASH_POLICIES as readonly string[]).includes(raw)
        ? (raw as CashPolicy)
        : 'none';
  return {
    commissions: json<CommissionGrid>('COMMISSION_GRID_JSON', {}),
    kyc: json<KycPolicy>('KYC_POLICY_JSON', {
      idRequiredFromXof: Number(
        process.env.KYC_ID_REQUIRED_FROM_XOF ?? 100_000,
      ),
      appliesTo: ['CASH_IN', 'CASH_OUT'],
    }),
    lowFloat: json<LowFloatThresholds>('LOW_FLOAT_JSON', {}),
    machineFirst: cashPolicy !== 'allowed',
    cashPolicy,
    edition,
    selfIdAtMachine:
      (process.env.ABM_SELF_ID ?? (edition === 'gab' ? 'true' : 'false')) ===
      'true',
  };
}
