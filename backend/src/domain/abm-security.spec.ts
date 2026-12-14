import { pinWeakness } from '../auth/password.js';
import {
  applyPostings,
  emptyBalances,
  insufficientFunds,
  postingsFor,
} from './ledger.js';
import { assetAccounts } from './types.js';

const base = {
  clientId: 'c',
  occurredAt: '2026-12-14T10:00:00Z',
  recordedBy: 'u',
  operator: 'ABM',
};

describe('ABM (cash machine) postings', () => {
  it('loads the machine from the drawer, pays withdrawals, and records what the bank owes', () => {
    let b = applyPostings(emptyBalances(), [
      { account: 'CASH', amount: 1_000_000 },
      { account: 'CAPITAL', amount: -1_000_000 },
    ]);
    b = applyPostings(
      b,
      postingsFor({ ...base, type: 'ABM_LOAD', amount: 800_000 }),
    );
    b = applyPostings(
      b,
      postingsFor({ ...base, type: 'ABM_DISPENSED', amount: 300_000 }),
    );
    b = applyPostings(
      b,
      postingsFor({ ...base, type: 'ABM_UNLOAD', amount: 100_000 }),
    );
    expect(b.CASH).toBe(300_000);
    expect(b.MACHINE_ABM).toBe(400_000);
    expect(b.FLOAT_ABM).toBe(300_000);
  });

  it('refuses to dispense more than the machine holds', () => {
    expect(
      insufficientFunds(
        emptyBalances(),
        postingsFor({ ...base, type: 'ABM_DISPENSED', amount: 1 }),
      ),
    ).toBe('MACHINE_ABM');
  });

  it('lists the machine and settlement accounts for an ABM platform', () => {
    expect(
      assetAccounts([
        { code: 'WAVE', kind: 'MOBILE_MONEY' },
        { code: 'ABM', kind: 'ABM' },
      ]),
    ).toEqual(['CASH', 'FLOAT_WAVE', 'MACHINE_ABM', 'FLOAT_ABM']);
  });
});

describe('pinWeakness', () => {
  it.each([
    ['1234', 'exactly 6 digits'],
    ['777777', 'repeat'],
    ['345678', 'sequence'],
    ['987654', 'sequence'],
    ['123456', 'sequence'],
    ['112233', 'common'],
  ])('refuses %s', (pin, why) => {
    expect(pinWeakness(pin)).toContain(why);
  });
  it('refuses a PIN taken from the phone number', () => {
    expect(pinWeakness('070000', '0700000101')).toContain('phone');
  });
  it('accepts a random PIN', () => {
    expect(pinWeakness('582417', '0700000101')).toBeNull();
  });
});
