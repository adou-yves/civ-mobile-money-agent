import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

/**
 * Machine-to-server authentication. Each ABM gateway holds its own secret key
 * (issued once by head office) and signs every request:
 *   X-ABM-Serial, X-ABM-Timestamp (ISO 8601),
 *   X-ABM-Signature = hex HMAC-SHA256(key, `${timestamp}.${rawBody}`)
 * The server refuses a timestamp more than two minutes off and any signature
 * it has already seen, so a captured request cannot be replayed.
 * Keys are stored encrypted (AES-256-GCM) with a key derived from ABM_KEY_SECRET
 * (or AUTH_SECRET).
 */
export const MAX_SKEW_MS = 120_000;

function masterKey(): Buffer {
  const s = process.env.ABM_KEY_SECRET ?? process.env.AUTH_SECRET;
  if (s && s.length >= 32) return createHash('sha256').update(s).digest();
  if (process.env.NODE_ENV === 'production')
    throw new Error('ABM_KEY_SECRET or AUTH_SECRET must be set in production');
  return randomBytes(32); // dev only: machines must be re-keyed after a restart
}
const master = masterKey();

export const newDeviceKey = () => randomBytes(32).toString('base64url');

export function sealKey(key: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', master, iv);
  const data = Buffer.concat([c.update(key, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data]
    .map((b) => b.toString('base64url'))
    .join('.');
}

export function openKey(sealed: string): string {
  const [iv, tag, data] = sealed
    .split('.')
    .map((p) => Buffer.from(p, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', master, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}

export const signRequest = (key: string, timestamp: string, body: string) =>
  createHmac('sha256', key).update(`${timestamp}.${body}`).digest('hex');

export function verifySignature(
  key: string,
  timestamp: string,
  body: string,
  signature: string,
  now = Date.now(),
): 'ok' | 'stale' | 'bad' {
  const at = Date.parse(timestamp);
  if (!Number.isFinite(at) || Math.abs(now - at) > MAX_SKEW_MS) return 'stale';
  const expected = Buffer.from(signRequest(key, timestamp, body), 'hex');
  const given = Buffer.from(signature, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected)
    ? 'ok'
    : 'bad';
}

/** Remembers recent signatures for the allowed clock skew window. */
export class ReplayGuard {
  private seen = new Map<string, number>();
  check(signature: string, now = Date.now()): boolean {
    for (const [s, t] of this.seen)
      if (now - t > 2 * MAX_SKEW_MS) this.seen.delete(s);
    if (this.seen.has(signature)) return false;
    this.seen.set(signature, now);
    return true;
  }
}

/** A one-time 6-digit code the customer types at the machine. */
export const newOrderCode = () =>
  String(randomInt(0, 1_000_000)).padStart(6, '0');

/** Looks a code up without storing it in clear; scoped to the point's machines. */
export const orderCodeHash = (kioskId: string, code: string) =>
  createHmac('sha256', master).update(`${kioskId}:${code}`).digest('hex');
