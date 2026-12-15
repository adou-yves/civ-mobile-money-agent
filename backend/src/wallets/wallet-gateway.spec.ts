import { describe, expect, it } from 'vitest';
import { SimulatedWalletGateway, phoneFromQr } from './wallet-gateway.js';

describe('phoneFromQr', () => {
  it('reads an Ivorian number from the payloads wallet apps use', () => {
    expect(phoneFromQr('tel:+2250707070707')).toBe('0707070707');
    expect(phoneFromQr('momo://pay?to=%2B2250102030405')).toBe('0102030405');
    expect(phoneFromQr('{"msisdn":"05 05 05 05 05"}')).toBe('0505050505');
    expect(phoneFromQr('https://pay.wave.com/m/M_abc')).toBeNull();
  });
});

describe('SimulatedWalletGateway', () => {
  it('pays out once per reference and fails numbers ending in 99', async () => {
    const g = new SimulatedWalletGateway();
    const req = {
      operator: 'MTN',
      msisdn: '0505050505',
      amount: 5_000,
      reference: 'r1',
    };
    const a = await g.payout(req);
    expect(a.status).toBe('SUCCEEDED');
    expect(await g.payout(req)).toEqual(a);
    expect(
      (await g.payout({ ...req, reference: 'r2', msisdn: '0505050599' }))
        .status,
    ).toBe('FAILED');
  });

  it('accepts the SMS code, refuses after three wrong ones', async () => {
    const g = new SimulatedWalletGateway();
    const base = {
      operator: 'ORANGE',
      msisdn: '0707070707',
      amount: 1_000,
      method: 'OTP' as const,
    };
    const c = await g.collect({ ...base, reference: 'a' });
    expect((await g.confirmOtp(c.id, g.demoOtp(c.id)!)).status).toBe(
      'SUCCEEDED',
    );
    const d = await g.collect({ ...base, reference: 'b' });
    const wrong = g.demoOtp(d.id) === '000000' ? '111111' : '000000';
    expect((await g.confirmOtp(d.id, wrong)).status).toBe('PENDING');
    await g.confirmOtp(d.id, wrong);
    expect((await g.confirmOtp(d.id, wrong)).status).toBe('FAILED');
  });
});
