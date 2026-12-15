import { estimateCommission } from './commission.js';
import { lowFloatAlerts } from './float-alerts.js';
import { checkKyc } from './kyc.js';
import { emptyBalances } from './ledger.js';
import { reconcile } from './reconciliation.js';

describe('estimateCommission', () => {
  const grid = {
    ORANGE: {
      CASH_OUT: [
        { upTo: 5_000, fixed: 50 },
        { upTo: null, rateBps: 50 },
      ],
    },
  };
  it('uses the first matching tier', () => {
    expect(estimateCommission(grid, 'ORANGE', 'CASH_OUT', 5_000)).toBe(50);
    expect(estimateCommission(grid, 'ORANGE', 'CASH_OUT', 100_001)).toBe(500);
  });
  it('returns 0 when no grid is configured', () => {
    expect(estimateCommission(grid, 'MTN', 'CASH_OUT', 10_000)).toBe(0);
  });
});

describe('checkKyc', () => {
  const policy = {
    idRequiredFromXof: 100_000,
    appliesTo: ['CASH_IN' as const, 'CASH_OUT' as const],
  };
  it('asks for ID at and above the threshold', () => {
    expect(
      checkKyc(policy, 'CASH_OUT', 100_000, { phone: '0700000000' }),
    ).toEqual({
      required: true,
      missing: ['idType', 'idNumber'],
    });
  });
  it('only needs a phone below the threshold', () => {
    expect(
      checkKyc(policy, 'CASH_IN', 99_999, { phone: '0700000000' }).missing,
    ).toEqual([]);
  });
  it('ignores non-customer operations', () => {
    expect(checkKyc(policy, 'FLOAT_PURCHASE', 1_000_000).required).toBe(false);
  });
});

describe('reconcile', () => {
  it('reports variances and balancing adjustments', () => {
    const b = { ...emptyBalances(), CASH: 100_000, FLOAT_MTN: 50_000 };
    const r = reconcile(b, { CASH: 99_000, FLOAT_MTN: 50_000 });
    expect(r.balanced).toBe(false);
    expect(r.totalVariance).toBe(-1_000);
    expect(r.adjustments).toEqual([
      { account: 'CASH', amount: -1_000 },
      { account: 'VARIANCE', amount: 1_000 },
    ]);
  });
});

describe('lowFloatAlerts', () => {
  it('lists accounts under threshold, worst first', () => {
    const b = {
      ...emptyBalances(),
      FLOAT_ORANGE: 10_000,
      FLOAT_WAVE: 1_000,
      CASH: 500_000,
    };
    const alerts = lowFloatAlerts(b, {
      FLOAT_ORANGE: 50_000,
      FLOAT_WAVE: 50_000,
      CASH: 100_000,
    });
    expect(alerts.map((a) => a.account)).toEqual([
      'FLOAT_WAVE',
      'FLOAT_ORANGE',
    ]);
  });
});
