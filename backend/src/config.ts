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
}

const json = <T>(name: string, fallback: T): T => {
  const raw = process.env[name];
  return raw ? (JSON.parse(raw) as T) : fallback;
};

export const BUSINESS_CONFIG = Symbol('BUSINESS_CONFIG');

export function loadBusinessConfig(): BusinessConfig {
  return {
    commissions: json<CommissionGrid>('COMMISSION_GRID_JSON', {}),
    kyc: json<KycPolicy>('KYC_POLICY_JSON', {
      idRequiredFromXof: Number(
        process.env.KYC_ID_REQUIRED_FROM_XOF ?? 100_000,
      ),
      appliesTo: ['CASH_IN', 'CASH_OUT'],
    }),
    lowFloat: json<LowFloatThresholds>('LOW_FLOAT_JSON', {}),
    machineFirst: process.env.COUNTER_CASH !== 'allowed',
  };
}
