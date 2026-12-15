import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { envNumber } from '../env.js';

export interface TokenClaims {
  /** Server-side session id: revoking the session kills the token at once. */
  sid: string;
  sub: string;
  exp: number;
}

function loadSecret(): string {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'AUTH_SECRET must be set to at least 32 characters in production',
    );
  }
  return randomBytes(32).toString('hex'); // dev only: tokens die on restart
}

const secret = loadSecret();
export const TOKEN_TTL_SECONDS = envNumber('AUTH_TTL_SECONDS', 12 * 3600, {
  min: 300,
  max: 24 * 3600,
});

const sign = (data: string) =>
  createHmac('sha256', secret).update(data).digest('base64url');

export function issueToken(
  sessionId: string,
  userId: string,
  now = Date.now(),
): string {
  const claims: TokenClaims = {
    sid: sessionId,
    sub: userId,
    exp: Math.floor(now / 1000) + TOKEN_TTL_SECONDS,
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
  try {
    const claims = JSON.parse(
      Buffer.from(body, 'base64url').toString(),
    ) as TokenClaims;
    return claims.exp * 1000 > now ? claims : null;
  } catch {
    return null;
  }
}
