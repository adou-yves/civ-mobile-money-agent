import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { LedgerStore } from '../store/ledger-store.js';
import type { Session, User } from '../store/ledger-store.js';
import { assertRole, canAccessKiosk } from './access.js';
import {
  AllowTemporaryPin,
  CurrentSession,
  CurrentUser,
  Public,
  RequestInfo,
} from './auth.guard.js';
import { AuthService, publicUser } from './auth.service.js';

const loginSchema = z.object({
  phone: z.string().regex(/^\d{10}$/),
  pin: z.string().regex(/^\d{4,6}$/),
});
const changePinSchema = z.object({
  currentPin: z.string().regex(/^\d{4,6}$/),
  newPin: z.string(),
});
type Meta = { ip?: string; userAgent?: string };

@Controller()
export class AuthController {
  constructor(
    private readonly store: LedgerStore,
    private readonly auth: AuthService,
  ) {}

  /** Phone number + 6-digit PIN. Five wrong PINs lock the account for 15 minutes. */
  @Public()
  @Post('auth/login')
  @HttpCode(200)
  login(
    @Body({ schema: loginSchema }) dto: { phone: string; pin: string },
    @RequestInfo() meta: Meta,
  ) {
    return this.auth.login(dto.phone, dto.pin, meta);
  }

  @AllowTemporaryPin()
  @Post('auth/logout')
  @HttpCode(200)
  async logout(
    @CurrentUser() user: User,
    @CurrentSession() session: Session,
    @RequestInfo() meta: Meta,
  ) {
    await this.auth.logout(user, session, meta);
    return { ok: true };
  }

  @AllowTemporaryPin()
  @Post('auth/change-pin')
  @HttpCode(200)
  changePin(
    @CurrentUser() user: User,
    @CurrentSession() session: Session,
    @Body({ schema: changePinSchema })
    dto: { currentPin: string; newPin: string },
    @RequestInfo() meta: Meta,
  ) {
    return this.auth.changePin(user, session, dto.currentPin, dto.newPin, meta);
  }

  @AllowTemporaryPin()
  @Get('me')
  async me(@CurrentUser() user: User) {
    const company = await this.store.getCompany(user.companyId);
    const kiosks = (await this.store.listKiosks(user.companyId)).filter(
      (k) => canAccessKiosk(user, k) && (user.role === 'ADMIN' || k.active),
    );
    const platforms = (await this.store.listPlatforms(user.companyId)).filter(
      (p) => p.active || user.role === 'ADMIN',
    );
    return { user: publicUser(user), company, kiosks, platforms };
  }

  /** Head office journal: sign-ins, failures, lockouts, every change. */
  @Get('audit')
  async audit(
    @CurrentUser() user: User,
    @Query({ schema: z.object({ day: z.iso.date() }) }) q: { day: string },
  ) {
    assertRole(user, 'ADMIN');
    const from = `${q.day}T00:00:00.000Z`;
    const to = new Date(Date.parse(from) + 864e5).toISOString();
    const names = new Map(
      (await this.store.listUsers(user.companyId)).map((u) => [u.id, u.name]),
    );
    return (await this.store.listAudit(user.companyId, from, to))
      .map((e) => ({ ...e, userName: e.userId ? names.get(e.userId) : null }))
      .reverse();
  }
}
