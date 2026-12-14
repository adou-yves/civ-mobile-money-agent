import { OperationType, Operator, Xof } from './types.js';

/**
 * Agent commission grid for one operator. Real grids are set in each operator's
 * agent contract and are often tiered by amount; load them from configuration.
 * Each tier applies to amounts up to and including `upTo` (null = no upper bound).
 */
export interface CommissionTier {
  upTo: Xof | null;
  /** Fixed commission in XOF, or a rate in basis points of the amount. */
  fixed?: Xof;
  rateBps?: number;
}

export type CommissionGrid = Partial<
  Record<Operator, Partial<Record<OperationType, CommissionTier[]>>>
>;

export function estimateCommission(
  grid: CommissionGrid,
  operator: Operator | undefined,
  type: OperationType,
  amount: Xof,
): Xof {
  if (!operator) return 0;
  const tiers = grid[operator]?.[type];
  if (!tiers?.length) return 0;
  const tier = tiers.find((t) => t.upTo === null || amount <= t.upTo);
  if (!tier) return 0;
  if (tier.fixed !== undefined) return tier.fixed;
  // Round down: operators pay whole francs.
  return Math.floor((amount * (tier.rateBps ?? 0)) / 10_000);
}
