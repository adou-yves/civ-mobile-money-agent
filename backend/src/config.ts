import { CommissionGrid } from './domain/commission.js';
import { LowFloatThresholds } from './domain/float-alerts.js';
import { KycPolicy } from './domain/kyc.js';
import { ConfigError, envBool, envChoice, envNumber } from './env.js';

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
  /** Largest operation a customer may do alone at a GAB (with an ID when above the threshold). */
  selfMaxXof: number;
}

export const CASH_POLICIES = ['none', 'fallback', 'allowed'] as const;
export type CashPolicy = (typeof CASH_POLICIES)[number];
export type Edition = 'agents' | 'gab';

const json = <T>(name: string, fallback: T): T => {
  const raw = process.env[name];
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new ConfigError(`${name} refused: not valid JSON`);
  }
};

export const BUSINESS_CONFIG = Symbol('BUSINESS_CONFIG');

export const EDITIONS = ['agents', 'gab'] as const;

export function loadBusinessConfig(): BusinessConfig {
  const edition = envChoice<Edition>('EDITION', EDITIONS, 'agents');
  const requested = envChoice<CashPolicy>(
    'COUNTER_CASH',
    CASH_POLICIES,
    'none',
  );
  if (edition === 'gab' && requested !== 'none')
    throw new ConfigError(
      `COUNTER_CASH=${requested} refused: the GAB-only edition has no counter, so no counter cash`,
    );
  const cashPolicy: CashPolicy = requested;
  const kyc = json<KycPolicy>('KYC_POLICY_JSON', {
    idRequiredFromXof: envNumber('KYC_ID_REQUIRED_FROM_XOF', 100_000, {
      min: 1_000,
      max: 10_000_000,
    }),
    appliesTo: ['CASH_IN', 'CASH_OUT'],
  });
  if (
    !Number.isInteger(kyc.idRequiredFromXof) ||
    kyc.idRequiredFromXof < 1_000 ||
    !Array.isArray(kyc.appliesTo)
  )
    throw new ConfigError(
      'KYC_POLICY_JSON refused: idRequiredFromXof must be a whole amount of at least 1 000 F',
    );
  const selfIdAtMachine = envBool('ABM_SELF_ID', edition === 'gab');
  const selfMaxXof = envNumber(
    'ABM_SELF_MAX_XOF',
    selfIdAtMachine ? 1_000_000 : kyc.idRequiredFromXof - 1,
    { min: 1_000, max: 10_000_000 },
  );
  if (!selfIdAtMachine && selfMaxXof >= kyc.idRequiredFromXof)
    throw new ConfigError(
      `ABM_SELF_MAX_XOF=${selfMaxXof} refused: without an ID check at the GAB (ABM_SELF_ID=true), self-service must stay below the ID threshold (${kyc.idRequiredFromXof} F)`,
    );
  return {
    commissions: json<CommissionGrid>('COMMISSION_GRID_JSON', {}),
    kyc,
    lowFloat: json<LowFloatThresholds>('LOW_FLOAT_JSON', {}),
    machineFirst: cashPolicy !== 'allowed',
    cashPolicy,
    edition,
    selfIdAtMachine,
    selfMaxXof,
  };
}
