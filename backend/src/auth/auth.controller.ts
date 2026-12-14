import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { z } from 'zod';
import { LedgerStore } from '../store/ledger-store.js';
import type { User } from '../store/ledger-store.js';
import { CurrentUser, Public } from './auth.guard.js';
import { verifyPin } from './password.js';
import { issueToken } from './token.js';

const loginSchema = z.object({
  phone: z.string().min(8),
  pin: z.string().regex(/^\d{4,6}$/),
});

export function publicUser(u: User) {
  const { pinHash: _ignored, ...rest } = u;
  return rest;
}

@Controller()
export class AuthController {
  constructor(private readonly store: LedgerStore) {}

  /**
   * Phone number + PIN sign-in. Production should add an SMS one-time code on
   * first sign-in per device and lock the account after repeated failures.
   */
  @Public()
  @Post('auth/login')
  @HttpCode(200)
  async login(
    @Body({ schema: loginSchema }) dto: { phone: string; pin: string },
  ) {
    const user = await this.store.findUserByPhone(dto.phone);
    if (!user || !user.active || !verifyPin(dto.pin, user.pinHash)) {
      throw new UnauthorizedException('phone number or PIN is incorrect');
    }
    const company = await this.store.getCompany(user.companyId);
    return { token: issueToken(user.id), user: publicUser(user), company };
  }

  @Get('me')
  async me(@CurrentUser() user: User) {
    const company = await this.store.getCompany(user.companyId);
    const kiosks = (await this.store.listKiosks(user.companyId)).filter(
      (k) =>
        user.role === 'ADMIN' ||
        (user.role === 'SUPERVISOR' && user.regions.includes(k.region)) ||
        user.kioskIds.includes(k.id),
    );
    return { user: publicUser(user), company, kiosks };
  }
}
