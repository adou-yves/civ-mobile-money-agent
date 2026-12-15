import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/** PINs are short, so they are hashed with scrypt and sign-in attempts are limited. */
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

/** Hash checked when the phone number is unknown, so both paths take the same time. */
export const DUMMY_PIN_HASH = hashPin('000000');

const COMMON = new Set([
  '123456',
  '654321',
  '121212',
  '112233',
  '123123',
  '102030',
  '010203',
  '696969',
  '159753',
]);

/**
 * Returns why a PIN is refused, or null if it is acceptable: exactly 6 digits,
 * not one repeated digit, not a run like 345678 or 987654, not a common PIN,
 * and not the user's own phone number digits.
 */
export function pinWeakness(pin: string, phone?: string): string | null {
  if (!/^\d{6}$/.test(pin)) return 'PIN must be exactly 6 digits';
  if (/^(\d)\1{5}$/.test(pin)) return 'PIN cannot repeat one digit';
  const d = pin.split('').map(Number);
  const steps = d.slice(1).map((x, i) => x - d[i]);
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1))
    return 'PIN cannot be a sequence';
  if (COMMON.has(pin)) return 'PIN is too common';
  if (phone && phone.includes(pin))
    return 'PIN cannot be part of the phone number';
  return null;
}
