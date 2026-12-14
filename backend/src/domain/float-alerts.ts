import { Balances, balanceOf } from './ledger.js';
import { AssetAccount, Xof } from './types.js';

export type LowFloatThresholds = Partial<Record<AssetAccount, Xof>>;

export interface FloatAlert {
  account: AssetAccount;
  balance: Xof;
  threshold: Xof;
}

/** Accounts whose balance has fallen below the owner's threshold, lowest cover first. */
export function lowFloatAlerts(
  balances: Balances,
  thresholds: LowFloatThresholds,
): FloatAlert[] {
  return (Object.entries(thresholds) as Array<[AssetAccount, Xof]>)
    .filter(([acc, t]) => balanceOf(balances, acc) < t)
    .map(([account, threshold]) => ({
      account,
      balance: balanceOf(balances, account),
      threshold,
    }))
    .sort((a, b) => a.balance / a.threshold - b.balance / b.threshold);
}
