import {
  applyPostings,
  assertBalanced,
  emptyBalances,
  insufficientFunds,
  postingsFor,
} from './ledger.js';
import { OperationInput, OperationType } from './types.js';

const op = (
  type: OperationType,
  amount: number,
  operator?: OperationInput['operator'],
): OperationInput => ({
  clientId: '00000000-0000-4000-8000-000000000001',
  type,
  amount,
  operator,
  occurredAt: '2026-12-14T10:00:00Z',
  recordedBy: 'agent-1',
});

describe('postingsFor', () => {
  it('cash-in moves value from operator float to the cash drawer', () => {
    expect(postingsFor(op('CASH_IN', 10_000, 'ORANGE'))).toEqual([
      { account: 'CASH', amount: 10_000 },
      { account: 'FLOAT_ORANGE', amount: -10_000 },
    ]);
  });

  it('cash-out moves value from the drawer to operator float', () => {
    const p = postingsFor(op('CASH_OUT', 5_000, 'WAVE'));
    expect(p).toContainEqual({ account: 'CASH', amount: -5_000 });
    expect(p).toContainEqual({ account: 'FLOAT_WAVE', amount: 5_000 });
  });

  it('every operation type produces a balanced entry', () => {
    for (const t of [
      'CASH_IN',
      'CASH_OUT',
      'FLOAT_PURCHASE',
      'CAPITAL_DEPOSIT',
      'CAPITAL_WITHDRAWAL',
      'COMMISSION_RECEIVED',
    ] as const) {
      expect(() =>
        assertBalanced(postingsFor(op(t, 1_234, 'MTN'))),
      ).not.toThrow();
    }
  });

  it('capital deposit without operator goes to the cash drawer', () => {
    expect(postingsFor(op('CAPITAL_DEPOSIT', 50_000))).toContainEqual({
      account: 'CASH',
      amount: 50_000,
    });
  });

  it('rejects non-integer, zero and negative amounts', () => {
    expect(() => postingsFor(op('CASH_IN', 10.5, 'MTN'))).toThrow();
    expect(() => postingsFor(op('CASH_IN', 0, 'MTN'))).toThrow();
    expect(() => postingsFor(op('CASH_IN', -1, 'MTN'))).toThrow();
  });

  it('requires an operator for float operations', () => {
    expect(() => postingsFor(op('CASH_OUT', 1_000))).toThrow(/operator/);
  });
});

describe('insufficientFunds', () => {
  it('blocks a cash-in when the operator float is too low', () => {
    const b = applyPostings(
      emptyBalances(),
      postingsFor(op('CAPITAL_DEPOSIT', 5_000, 'MOOV')),
    );
    expect(
      insufficientFunds(b, postingsFor(op('CASH_IN', 6_000, 'MOOV'))),
    ).toBe('FLOAT_MOOV');
    expect(
      insufficientFunds(b, postingsFor(op('CASH_IN', 5_000, 'MOOV'))),
    ).toBeNull();
  });
});

describe('operations served by the ABM', () => {
  it('moves the notes in and out of the machine, never the drawer', () => {
    const dep = postingsFor({
      ...op('CASH_IN', 40_000, 'WAVE'),
      viaMachine: 'ABM',
    });
    expect(dep).toEqual([
      { account: 'MACHINE_ABM', amount: 40_000 },
      { account: 'FLOAT_WAVE', amount: -40_000 },
    ]);
    const wd = postingsFor({
      ...op('CASH_OUT', 25_000, 'MTN'),
      viaMachine: 'ABM',
    });
    expect(wd).toEqual([
      { account: 'MACHINE_ABM', amount: -25_000 },
      { account: 'FLOAT_MTN', amount: 25_000 },
    ]);
    for (const p of [...dep, ...wd]) expect(p.account).not.toBe('CASH');
  });

  it('lets head office load and collect the machine without the drawer', () => {
    expect(postingsFor(op('ABM_REPLENISH', 1_000_000, 'ABM'))).toEqual([
      { account: 'MACHINE_ABM', amount: 1_000_000 },
      { account: 'CAPITAL', amount: -1_000_000 },
    ]);
    expect(postingsFor(op('ABM_COLLECT', 300_000, 'ABM'))).toEqual([
      { account: 'MACHINE_ABM', amount: -300_000 },
      { account: 'CAPITAL', amount: 300_000 },
    ]);
  });
});
