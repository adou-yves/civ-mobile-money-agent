import { abmHealth, dispensedSince, reportChanges } from './abm-health.js';
import type { AbmReport } from './abm-health.js';
import { fillCassettes, payOut } from './abm-simulator.js';
import {
  ReplayGuard,
  openKey,
  sealKey,
  signRequest,
  verifySignature,
} from './abm-signature.js';

const report = (patch: Partial<AbmReport> = {}): AbmReport => ({
  state: 'IN_SERVICE',
  cassettes: fillCassettes(1_000_000),
  dispensedCounter: 0,
  faults: [],
  doorOpen: false,
  ...patch,
});
const opts = { offlineAfterMs: 180_000, lowCash: 500_000 };
const now = Date.parse('2026-12-14T12:00:00Z');
const recent = '2026-12-14T11:59:00Z';

describe('ABM health', () => {
  it('ranks never connected, offline, fault, out of service, low cash, ok', () => {
    expect(abmHealth(null, null, now, opts)).toBe('NOT_CONNECTED');
    expect(abmHealth(report(), '2026-12-14T11:50:00Z', now, opts)).toBe(
      'OFFLINE',
    );
    expect(abmHealth(report({ faults: ['Bourrage'] }), recent, now, opts)).toBe(
      'FAULT',
    );
    expect(abmHealth(report({ doorOpen: true }), recent, now, opts)).toBe(
      'FAULT',
    );
    expect(
      abmHealth(report({ state: 'OUT_OF_SERVICE' }), recent, now, opts),
    ).toBe('OUT_OF_SERVICE');
    expect(
      abmHealth(
        report({ cassettes: fillCassettes(300_000) }),
        recent,
        now,
        opts,
      ),
    ).toBe('LOW_CASH');
    expect(abmHealth(report(), recent, now, opts)).toBe('OK');
  });

  it('posts only new withdrawals and treats a lower counter as a reset', () => {
    expect(dispensedSince(null, 500_000)).toEqual({ amount: 0, reset: false });
    expect(dispensedSince(500_000, 650_000)).toEqual({
      amount: 150_000,
      reset: false,
    });
    expect(dispensedSince(650_000, 0)).toEqual({ amount: 0, reset: true });
  });

  it('turns report changes into timeline events', () => {
    expect(reportChanges(null, report())).toEqual(['CONNECTED']);
    expect(
      reportChanges(
        report(),
        report({ state: 'FAULT', faults: ['Bourrage'], doorOpen: true }),
      ),
    ).toEqual(['STATE_FAULT', 'FAULT:Bourrage', 'DOOR_OPENED']);
  });

  it('fills and pays out with real notes', () => {
    const c = fillCassettes(290_000);
    expect(c[0].count * 10_000 + c[1].count * 5_000).toBe(290_000);
    expect(payOut(c, 25_000)).not.toBeNull();
    expect(payOut(c, 2_500)).toBeNull();
    expect(payOut(c, 1_000_000)).toBeNull();
  });
});

describe('ABM request signing', () => {
  it('accepts the right key only, within two minutes', () => {
    const at = new Date(now).toISOString();
    const sig = signRequest('k1', at, '{"a":1}');
    expect(verifySignature('k1', at, '{"a":1}', sig, now)).toBe('ok');
    expect(verifySignature('k2', at, '{"a":1}', sig, now)).toBe('bad');
    expect(verifySignature('k1', at, '{"a":2}', sig, now)).toBe('bad');
    expect(verifySignature('k1', at, '{"a":1}', sig, now + 10 * 60_000)).toBe(
      'stale',
    );
    expect(verifySignature('k1', 'yesterday', '{}', sig, now)).toBe('stale');
  });

  it('refuses a replayed signature and keeps keys encrypted', () => {
    const g = new ReplayGuard();
    expect(g.check('abc', now)).toBe(true);
    expect(g.check('abc', now + 1000)).toBe(false);
    const sealed = sealKey('secret-key');
    expect(sealed).not.toContain('secret-key');
    expect(openKey(sealed)).toBe('secret-key');
  });
});
