import { afterEach, describe, expect, it } from 'vitest';
import { loadBusinessConfig } from './config.js';
import {
  ConfigError,
  envBool,
  envChoice,
  envNumber,
  productionProblems,
} from './env.js';

const KEYS = [
  'X_NUM',
  'X_CHOICE',
  'X_BOOL',
  'EDITION',
  'COUNTER_CASH',
  'ABM_SELF_ID',
  'ABM_SELF_MAX_XOF',
  'KYC_ID_REQUIRED_FROM_XOF',
  'LOW_FLOAT_JSON',
];
afterEach(() => KEYS.forEach((k) => delete process.env[k]));

describe('settings read from the environment', () => {
  it('refuses numbers that are not numbers or out of range', () => {
    const range = { min: 3, max: 10 };
    expect(envNumber('X_NUM', 5, range)).toBe(5);
    process.env.X_NUM = '7';
    expect(envNumber('X_NUM', 5, range)).toBe(7);
    for (const bad of ['five', '0', '11', '4.5', 'NaN']) {
      process.env.X_NUM = bad;
      expect(() => envNumber('X_NUM', 5, range)).toThrow(ConfigError);
    }
  });

  it('refuses unknown choices and booleans instead of guessing', () => {
    process.env.X_CHOICE = 'GAB';
    expect(() => envChoice('X_CHOICE', ['agents', 'gab'], 'agents')).toThrow(
      /expected one of agents, gab/,
    );
    process.env.X_BOOL = 'yes';
    expect(() => envBool('X_BOOL', false)).toThrow(ConfigError);
    process.env.X_BOOL = 'true';
    expect(envBool('X_BOOL', false)).toBe(true);
  });
});

describe('business settings of the two editions', () => {
  it('edition 1 by default: agents, no counter cash, self-service below the ID threshold', () => {
    const c = loadBusinessConfig();
    expect(c).toMatchObject({
      edition: 'agents',
      cashPolicy: 'none',
      selfIdAtMachine: false,
      selfMaxXof: 99_999,
    });
  });

  it('edition 2: no counter cash ever, ID read at the GAB up to 1 000 000 F', () => {
    process.env.EDITION = 'gab';
    expect(loadBusinessConfig()).toMatchObject({
      cashPolicy: 'none',
      selfIdAtMachine: true,
      selfMaxXof: 1_000_000,
    });
    process.env.COUNTER_CASH = 'allowed';
    expect(() => loadBusinessConfig()).toThrow(/no counter cash/);
  });

  it('refuses typos and limits that would skip the ID check', () => {
    process.env.EDITION = 'GAB';
    expect(() => loadBusinessConfig()).toThrow(ConfigError);
    delete process.env.EDITION;
    process.env.COUNTER_CASH = 'nope';
    expect(() => loadBusinessConfig()).toThrow(ConfigError);
    delete process.env.COUNTER_CASH;
    process.env.ABM_SELF_MAX_XOF = '500000';
    expect(() => loadBusinessConfig()).toThrow(/below the ID threshold/);
    process.env.ABM_SELF_ID = 'true';
    expect(loadBusinessConfig().selfMaxXof).toBe(500_000);
    process.env.LOW_FLOAT_JSON = '{oops';
    expect(() => loadBusinessConfig()).toThrow(/not valid JSON/);
  });
});

describe('production guard', () => {
  const safe = {
    NODE_ENV: 'production',
    AUTH_SECRET: 'a'.repeat(40),
    ABM_KEY_SECRET: 'b'.repeat(40),
    WALLET_GATEWAY: 'operators',
  };

  it('accepts a clean production setup and ignores development', () => {
    expect(productionProblems(safe)).toEqual([]);
    expect(productionProblems({ DEMO_SEED: 'true' })).toEqual([]);
  });

  it('refuses demo data, the simulators, open CORS and shared secrets', () => {
    const p = productionProblems({
      NODE_ENV: 'production',
      AUTH_SECRET: 'a'.repeat(40),
      ABM_KEY_SECRET: 'a'.repeat(40),
      DEMO_SEED: 'true',
      WEB_DIR: '/srv/web',
      CORS_ORIGIN: 'https://app.example, *',
      BOOTSTRAP_ADMIN_PIN: '730518',
    }).join('\n');
    for (const word of [
      'DEMO_SEED',
      'WEB_DIR',
      'CORS_ORIGIN',
      'must differ',
      'simulator',
      'BOOTSTRAP_ADMIN_PIN',
    ])
      expect(p).toContain(word);
  });
});
