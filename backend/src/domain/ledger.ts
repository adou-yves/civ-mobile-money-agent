import {
  AssetAccount,
  OperationInput,
  Posting,
  floatAccount,
  isAssetAccount,
  machineAccount,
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
  // Where the customer's notes go: the agent's drawer, or the point's ABM.
  const notes: AssetAccount = op.viaMachine
    ? machineAccount(op.viaMachine)
    : 'CASH';

  switch (op.type) {
    case 'CASH_IN':
      return [
        { account: notes, amount: a },
        { account: needOperator(), amount: -a },
      ];
    case 'CASH_OUT':
      return [
        { account: notes, amount: -a },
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
    // ABM (cash machine) hosted at the point.
    case 'ABM_LOAD':
      // Staff move cash from the drawer into the machine's cassettes.
      needOperator();
      return [
        { account: machineAccount(op.operator!), amount: a },
        { account: 'CASH', amount: -a },
      ];
    case 'ABM_UNLOAD':
      // Cash taken back out of the machine (unload or reject bin).
      needOperator();
      return [
        { account: 'CASH', amount: a },
        { account: machineAccount(op.operator!), amount: -a },
      ];
    case 'ABM_REPLENISH':
      // Head office (or its cash-in-transit company) brings cash to the machine.
      needOperator();
      return [
        { account: machineAccount(op.operator!), amount: a },
        { account: 'CAPITAL', amount: -a },
      ];
    case 'ABM_COLLECT':
      // Surplus notes collected from the machine for head office or the bank.
      needOperator();
      return [
        { account: machineAccount(op.operator!), amount: -a },
        { account: 'CAPITAL', amount: a },
      ];
    case 'ABM_DISPENSED':
      // Withdrawals paid out by the machine (from its counter or journal):
      // the cash is gone and the bank now owes the same amount.
      return [
        { account: needOperator(), amount: a },
        { account: machineAccount(op.operator!), amount: -a },
      ];
  }
}

export function assertBalanced(postings: Posting[]): void {
  const sum = postings.reduce((s, p) => s + p.amount, 0);
  if (sum !== 0) throw new LedgerError(`entry is unbalanced by ${sum} XOF`);
}

/** Balance per account; an account never posted to reads as 0. */
export type Balances = Record<string, number>;

export function emptyBalances(): Balances {
  return { CASH: 0, CAPITAL: 0, INCOME: 0, VARIANCE: 0 };
}

export const balanceOf = (b: Balances, account: string): number =>
  b[account] ?? 0;

export function applyPostings(
  balances: Balances,
  postings: Posting[],
): Balances {
  const next = { ...balances };
  for (const p of postings)
    next[p.account] = balanceOf(next, p.account) + p.amount;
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
  for (const p of postings) {
    if (
      p.amount < 0 &&
      isAssetAccount(p.account) &&
      balanceOf(after, p.account) < 0
    )
      return p.account;
  }
  return null;
}
