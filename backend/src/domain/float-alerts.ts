import { Balances, balanceOf } from './ledger.js';
import { AssetAccount, Xof } from './types.js';

export type LowFloatThresholds = Partial<Record<AssetAccount, Xof>>;

export interface FloatAlert {
  account: AssetAccount;
  balance: Xof;
  threshold: Xof;
}

/**
 * Accounts whose balance has fallen below the owner's threshold, lowest cover first.
 * An account the point has never used (e.g. an ABM at a point without a machine)
 * raises no alert; the cash drawer always does.
 */
export function lowFloatAlerts(
  balances: Balances,
  thresholds: LowFloatThresholds,
): FloatAlert[] {
  return (Object.entries(thresholds) as Array<[AssetAccount, Xof]>)
    .filter(
      ([acc, t]) =>
        (acc === 'CASH' || acc in balances) && balanceOf(balances, acc) < t,
    )
    .map(([account, threshold]) => ({
      account,
      balance: balanceOf(balances, account),
      threshold,
    }))
    .sort((a, b) => a.balance / a.threshold - b.balance / b.threshold);
}
