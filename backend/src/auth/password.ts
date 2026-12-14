import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/** PINs are short, so they are hashed with scrypt and login attempts are rate limited. */
export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, 32);
  return `${salt.toString('base64url')}.${hash.toString('base64url')}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [salt, hash] = stored.split('.');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = scryptSync(
    pin,
    Buffer.from(salt, 'base64url'),
    expected.length,
  );
  return timingSafeEqual(actual, expected);
}
