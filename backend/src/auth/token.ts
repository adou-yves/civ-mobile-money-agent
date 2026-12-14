import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface TokenClaims {
  sub: string;
  exp: number;
}

/**
 * Minimal signed session token (HMAC-SHA256). Set AUTH_SECRET in every
 * environment; the random fallback only suits local development and makes
 * tokens invalid after a restart.
 */
const secret = process.env.AUTH_SECRET ?? randomBytes(32).toString('hex');
const TTL_SECONDS = Number(process.env.AUTH_TTL_SECONDS ?? 12 * 3600);

const sign = (data: string) =>
  createHmac('sha256', secret).update(data).digest('base64url');

export function issueToken(userId: string, now = Date.now()): string {
  const claims: TokenClaims = {
    sub: userId,
    exp: Math.floor(now / 1000) + TTL_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${body}.${sign(body)}`;
}

export function verifyToken(
  token: string,
  now = Date.now(),
): TokenClaims | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given))
    return null;
  const claims = JSON.parse(
    Buffer.from(body, 'base64url').toString(),
  ) as TokenClaims;
  return claims.exp * 1000 > now ? claims : null;
}
