import { Balances, balanceOf } from './ledger.js';
import { AssetAccount, Posting, Xof } from './types.js';

export interface ReconciliationLine {
  account: AssetAccount;
  expected: Xof;
  counted: Xof;
  /** counted - expected: positive = surplus, negative = shortfall. */
  variance: Xof;
}

export interface ReconciliationResult {
  lines: ReconciliationLine[];
  balanced: boolean;
  totalVariance: Xof;
  /** Postings that bring the ledger in line with what was counted, booked against VARIANCE. */
  adjustments: Posting[];
}

/**
 * End-of-day check: compares what the ledger expects in the drawer and in each
 * operator float with what the agent counted (cash) or read on the operator's
 * balance screen (floats). Accounts not counted are skipped.
 */
export function reconcile(
  balances: Balances,
  counted: Partial<Record<AssetAccount, Xof>>,
): ReconciliationResult {
  const lines: ReconciliationLine[] = [];
  const adjustments: Posting[] = [];
  for (const [account, c] of Object.entries(counted) as Array<
    [AssetAccount, Xof | undefined]
  >) {
    if (c === undefined) continue;
    const expected = balanceOf(balances, account);
    const variance = c - expected;
    lines.push({ account, expected, counted: c, variance });
    if (variance !== 0) {
      adjustments.push(
        { account, amount: variance },
        { account: 'VARIANCE', amount: -variance },
      );
    }
  }
  const totalVariance = lines.reduce((s, l) => s + l.variance, 0);
  return {
    lines,
    balanced: lines.every((l) => l.variance === 0),
    totalVariance,
    adjustments,
  };
}
