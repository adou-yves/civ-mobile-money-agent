import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { LedgerStore } from '../store/ledger-store.js';
import type { Session, User } from '../store/ledger-store.js';
import { AuditService } from './audit.service.js';
import { DUMMY_PIN_HASH, hashPin, pinWeakness, verifyPin } from './password.js';
import { issueToken, verifyToken } from './token.js';
import { envNumber } from '../env.js';

export const MAX_FAILED_ATTEMPTS = envNumber('AUTH_MAX_FAILED', 5, {
  min: 3,
  max: 10,
});
export const LOCK_MINUTES = envNumber('AUTH_LOCK_MINUTES', 15, {
  min: 5,
  max: 1440,
});
/** A session unused for this long is closed; the app also signs out on its own. */
export const IDLE_MINUTES = envNumber('AUTH_IDLE_MINUTES', 30, {
  min: 5,
  max: 120,
});
const IP_WINDOW_MS = 5 * 60_000;
const IP_MAX_ATTEMPTS = envNumber('AUTH_IP_MAX_ATTEMPTS', 20, {
  min: 5,
  max: 200,
});

export function publicUser(u: User) {
  const { pinHash: _p, failedAttempts: _f, ...rest } = u;
  return rest;
}

@Injectable()
export class AuthService {
  /** Sign-in attempts per IP address, to slow down guessing across many accounts. */
  private ipAttempts = new Map<string, number[]>();

  constructor(
    private readonly store: LedgerStore,
    private readonly audit: AuditService,
  ) {}

  async login(
    phone: string,
    pin: string,
    meta: { ip?: string; userAgent?: string },
  ) {
    this.throttleIp(meta.ip ?? 'unknown');
    const user = await this.store.findUserByPhone(phone);
    const now = new Date();
    // Always run one hash check so unknown numbers cannot be told apart by timing.
    const pinOk = verifyPin(pin, user?.pinHash ?? DUMMY_PIN_HASH);
    if (!user)
      throw new UnauthorizedException('phone number or PIN is incorrect');

    if (user.lockedUntil && Date.parse(user.lockedUntil) > now.getTime()) {
      await this.audit.log(user, 'LOGIN_BLOCKED', user.id, undefined, meta);
      throw new HttpException(
        {
          message: 'account locked after too many wrong PINs',
          lockedUntil: user.lockedUntil,
        },
        HttpStatus.LOCKED,
      );
    }
    if (!pinOk || !user.active) {
      const failed = user.failedAttempts + 1;
      const lock = failed >= MAX_FAILED_ATTEMPTS;
      await this.store.updateUser(user.id, {
        failedAttempts: lock ? 0 : failed,
        lockedUntil: lock
          ? new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString()
          : user.lockedUntil,
      });
      await this.audit.log(
        user,
        lock ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
        user.id,
        { failed },
        meta,
      );
      throw new UnauthorizedException('phone number or PIN is incorrect');
    }

    await this.store.updateUser(user.id, {
      failedAttempts: 0,
      lockedUntil: null,
    });
    const session = await this.store.createSession({
      userId: user.id,
      createdAt: now.toISOString(),
      lastSeenAt: now.toISOString(),
      revokedAt: null,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    await this.audit.log(user, 'LOGIN', user.id, undefined, meta);
    const fresh = (await this.store.getUser(user.id))!;
    return {
      token: issueToken(session.id, user.id),
      user: publicUser(fresh),
      company: await this.store.getCompany(user.companyId),
      idleMinutes: IDLE_MINUTES,
    };
  }

  /** Resolves a bearer token to its live session and user, or null. */
  async authenticate(
    token: string,
  ): Promise<{ user: User; session: Session } | null> {
    const claims = verifyToken(token);
    if (!claims) return null;
    const session = await this.store.getSession(claims.sid);
    if (!session || session.revokedAt || session.userId !== claims.sub)
      return null;
    const now = Date.now();
    if (now - Date.parse(session.lastSeenAt) > IDLE_MINUTES * 60_000) {
      await this.store.revokeSession(session.id, new Date(now).toISOString());
      return null;
    }
    const user = await this.store.getUser(session.userId);
    if (!user || !user.active) return null;
    await this.store.touchSession(session.id, new Date(now).toISOString());
    return { user, session };
  }

  async logout(user: User, session: Session, meta: { ip?: string }) {
    await this.store.revokeSession(session.id, new Date().toISOString());
    await this.audit.log(user, 'LOGOUT', user.id, undefined, meta);
  }

  async changePin(
    user: User,
    session: Session,
    currentPin: string,
    newPin: string,
    meta: { ip?: string },
  ) {
    if (!verifyPin(currentPin, user.pinHash))
      throw new UnauthorizedException('current PIN is incorrect');
    if (currentPin === newPin)
      throw new BadRequestException(
        'choose a PIN different from the current one',
      );
    const weak = pinWeakness(newPin, user.phone);
    if (weak) throw new BadRequestException(weak);
    await this.store.updateUser(user.id, {
      pinHash: hashPin(newPin),
      mustChangePin: false,
    });
    // Sign out every other device; keep this one.
    await this.store.revokeUserSessions(user.id, new Date().toISOString());
    const s = await this.store.createSession({
      ...session,
      createdAt: new Date().toISOString(),
      revokedAt: null,
    });
    await this.audit.log(user, 'PIN_CHANGED', user.id, undefined, meta);
    return {
      token: issueToken(s.id, user.id),
      user: publicUser((await this.store.getUser(user.id))!),
    };
  }

  private throttleIp(ip: string) {
    const now = Date.now();
    const recent = (this.ipAttempts.get(ip) ?? []).filter(
      (t) => now - t < IP_WINDOW_MS,
    );
    recent.push(now);
    this.ipAttempts.set(ip, recent);
    if (recent.length > IP_MAX_ATTEMPTS) {
      throw new HttpException(
        'too many sign-in attempts, try again in a few minutes',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
