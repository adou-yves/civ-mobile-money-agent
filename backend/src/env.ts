/**
 * Reads settings from the environment and refuses bad values at start-up,
 * so a typo can never weaken security silently (for example AUTH_MAX_FAILED=five
 * would otherwise turn into NaN and switch the PIN lockout off).
 */
export class ConfigError extends Error {}

export function envNumber(
  name: string,
  fallback: number,
  range: { min: number; max: number; integer?: boolean },
): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (
    !Number.isFinite(n) ||
    n < range.min ||
    n > range.max ||
    (range.integer !== false && !Number.isInteger(n))
  )
    throw new ConfigError(
      `${name}=${raw} refused: expected ${range.integer === false ? 'a number' : 'a whole number'} from ${range.min} to ${range.max}`,
    );
  return n;
}

export function envChoice<T extends string>(
  name: string,
  values: readonly T[],
  fallback: T,
): T {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  if (!(values as readonly string[]).includes(raw))
    throw new ConfigError(
      `${name}=${raw} refused: expected one of ${values.join(', ')}`,
    );
  return raw as T;
}

export function envBool(name: string, fallback: boolean): boolean {
  return envChoice(name, ['true', 'false'], fallback ? 'true' : 'false') ===
    'true'
    ? true
    : false;
}

export const isProduction = () => process.env.NODE_ENV === 'production';

/**
 * Settings that are fine on a laptop but dangerous on a live server. In
 * production (NODE_ENV=production) the server refuses to start with any of
 * them. Returns the list of problems (empty when safe).
 */
export function productionProblems(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  if (env.NODE_ENV !== 'production') return [];
  const problems: string[] = [];
  if (env.DEMO_SEED === 'true')
    problems.push(
      'DEMO_SEED=true creates demo accounts with a published PIN and demo GAB keys',
    );
  if (env.WEB_DIR)
    problems.push(
      'WEB_DIR serves the web app from the API without its strict headers: host the web app separately',
    );
  if ((env.CORS_ORIGIN ?? '').split(',').some((o) => o.trim() === '*'))
    problems.push('CORS_ORIGIN=* lets any website call the API');
  if (!env.ABM_KEY_SECRET || env.ABM_KEY_SECRET.length < 32)
    problems.push(
      'ABM_KEY_SECRET (32+ characters) must be set: GAB keys and order codes must not depend on AUTH_SECRET',
    );
  else if (env.ABM_KEY_SECRET === env.AUTH_SECRET)
    problems.push('ABM_KEY_SECRET must differ from AUTH_SECRET');
  if ((env.WALLET_GATEWAY ?? 'simulated') === 'simulated')
    problems.push(
      'the wallet gateway is the simulator (payments approve themselves): connect the operator APIs first',
    );
  if (env.BOOTSTRAP_ADMIN_PIN)
    problems.push(
      'BOOTSTRAP_ADMIN_PIN is still set: remove it once the first admin exists',
    );
  return problems;
}

export function assertProductionSafe(env: NodeJS.ProcessEnv = process.env) {
  const p = productionProblems(env);
  if (p.length)
    throw new ConfigError(
      `refusing to start in production:\n - ${p.join('\n - ')}`,
    );
}
