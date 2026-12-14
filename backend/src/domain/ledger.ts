import {
  ASSET_ACCOUNTS,
  Account,
  AssetAccount,
  OperationInput,
  Posting,
  floatAccount,
} from './types.js';

export class LedgerError extends Error {}

/**
 * Turns a counter operation into balanced postings from the kiosk's point of view.
 * Cash-in and cash-out are pure asset swaps for the agent: the customer's cash
 * goes into the drawer and the same value of e-money leaves the operator float
 * (and the reverse for cash-out). Customer fees are charged by the operator on
 * the wallet; the agent's share arrives later as COMMISSION_RECEIVED.
 */
export function postingsFor(op: OperationInput): Posting[] {
  const a = op.amount;
  if (!Number.isSafeInteger(a) || a <= 0) {
    throw new LedgerError('amount must be a positive whole number of XOF');
  }
  const needOperator = () => {
    if (!op.operator) throw new LedgerError(`${op.type} requires an operator`);
    return floatAccount(op.operator);
  };
  // For capital movements, no operator means the cash drawer.
  const target: AssetAccount = op.operator ? floatAccount(op.operator) : 'CASH';

  switch (op.type) {
    case 'CASH_IN':
      return [
        { account: 'CASH', amount: a },
        { account: needOperator(), amount: -a },
      ];
    case 'CASH_OUT':
      return [
        { account: 'CASH', amount: -a },
        { account: needOperator(), amount: a },
      ];
    case 'FLOAT_PURCHASE':
      // E-money bought from a master distributor, paid from the drawer.
      return [
        { account: needOperator(), amount: a },
        { account: 'CASH', amount: -a },
      ];
    case 'CAPITAL_DEPOSIT':
      return [
        { account: target, amount: a },
        { account: 'CAPITAL', amount: -a },
      ];
    case 'CAPITAL_WITHDRAWAL':
      return [
        { account: target, amount: -a },
        { account: 'CAPITAL', amount: a },
      ];
    case 'COMMISSION_RECEIVED':
      return [
        { account: needOperator(), amount: a },
        { account: 'INCOME', amount: -a },
      ];
  }
}

export function assertBalanced(postings: Posting[]): void {
  const sum = postings.reduce((s, p) => s + p.amount, 0);
  if (sum !== 0) throw new LedgerError(`entry is unbalanced by ${sum} XOF`);
}

export type Balances = Record<Account, number>;

export function emptyBalances(): Balances {
  const b = { CAPITAL: 0, INCOME: 0, VARIANCE: 0 } as Balances;
  for (const acc of ASSET_ACCOUNTS) b[acc] = 0;
  return b;
}

export function applyPostings(
  balances: Balances,
  postings: Posting[],
): Balances {
  const next = { ...balances };
  for (const p of postings) next[p.account] += p.amount;
  return next;
}

/**
 * Checks that an operation would not drive an asset account below zero:
 * an agent cannot pay out cash it does not have, nor send e-money it does not hold.
 */
export function insufficientFunds(
  balances: Balances,
  postings: Posting[],
): AssetAccount | null {
  const after = applyPostings(balances, postings);
  for (const acc of ASSET_ACCOUNTS) {
    if (
      after[acc] < 0 &&
      postings.some((p) => p.account === acc && p.amount < 0)
    )
      return acc;
  }
  return null;
}
