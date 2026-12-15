import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  UnprocessableEntityException,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { assertRole } from '../auth/access.js';
import { AuditService } from '../auth/audit.service.js';
import type { RequestMeta } from '../auth/audit.service.js';
import { CurrentUser, RequestInfo } from '../auth/auth.guard.js';
import { publicUser } from '../auth/auth.service.js';
import { hashPin, pinWeakness } from '../auth/password.js';
import { BUSINESS_CONFIG } from '../config.js';
import type { BusinessConfig } from '../config.js';
import { LedgerStore, ROLES } from '../store/ledger-store.js';
import type { User } from '../store/ledger-store.js';

const phone = z.string().regex(/^\d{10}$/, 'Ivorian number, 10 digits');
const pin = z.string().regex(/^\d{6}$/, 'PIN of 6 digits');
const createUserSchema = z.object({
  name: z.string().min(1).max(120),
  phone,
  /** Temporary PIN: the user must choose their own at first sign-in. */
  pin,
  role: z.enum(ROLES),
  kioskIds: z.array(z.uuid()).default([]),
});
const updateUserSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  role: z.enum(ROLES).optional(),
  kioskIds: z.array(z.uuid()).optional(),
  active: z.boolean().optional(),
});
const resetPinSchema = z.object({ pin });

/** Staff management, head office only. */
@Controller('users')
export class UsersController {
  constructor(
    private readonly store: LedgerStore,
    private readonly audit: AuditService,
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  /** The GAB-only edition has no points with agents: head office staff only. */
  private assertRoleAllowed(role?: string) {
    if (role === 'AGENT' && this.config.edition === 'gab')
      throw new UnprocessableEntityException({
        code: 'NO_AGENTS',
        message: 'this company operates through GABs only: no agent accounts',
      });
  }

  @Get()
  async list(@CurrentUser() user: User) {
    assertRole(user, 'ADMIN');
    return (await this.store.listUsers(user.companyId)).map(publicUser);
  }

  @Post()
  async create(
    @CurrentUser() user: User,
    @Body({ schema: createUserSchema }) dto: z.infer<typeof createUserSchema>,
    @RequestInfo() meta: RequestMeta,
  ) {
    assertRole(user, 'ADMIN');
    this.assertRoleAllowed(dto.role);
    if (await this.store.findUserByPhone(dto.phone)) {
      throw new ConflictException(
        'a user with this phone number already exists',
      );
    }
    this.assertStrong(dto.pin, dto.phone);
    await this.assertOwnKiosks(user, dto.kioskIds);
    const { pin: p, ...rest } = dto;
    const created = await this.store.createUser({
      ...rest,
      companyId: user.companyId,
      pinHash: hashPin(p),
      active: true,
      mustChangePin: true,
      failedAttempts: 0,
      lockedUntil: null,
    });
    await this.audit.log(
      user,
      'USER_CREATED',
      created.name,
      { role: created.role },
      meta,
    );
    return publicUser(created);
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: User,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: updateUserSchema }) dto: z.infer<typeof updateUserSchema>,
    @RequestInfo() meta: RequestMeta,
  ) {
    assertRole(user, 'ADMIN');
    const target = await this.target(user, id);
    this.assertRoleAllowed(dto.role);
    if (
      target.id === user.id &&
      (dto.active === false || dto.role === 'AGENT')
    ) {
      throw new ConflictException('you cannot deactivate or demote yourself');
    }
    if (dto.kioskIds) await this.assertOwnKiosks(user, dto.kioskIds);
    const updated = await this.store.updateUser(id, dto);
    if (dto.active === false || dto.role)
      await this.store.revokeUserSessions(id, new Date().toISOString());
    await this.audit.log(
      user,
      dto.active === false ? 'USER_DEACTIVATED' : 'USER_UPDATED',
      updated.name,
      dto,
      meta,
    );
    return publicUser(updated);
  }

  /** Issues a temporary PIN, unlocks the account and signs the user out everywhere. */
  @Post(':id/reset-pin')
  @HttpCode(200)
  async resetPin(
    @CurrentUser() user: User,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: resetPinSchema }) dto: { pin: string },
    @RequestInfo() meta: RequestMeta,
  ) {
    assertRole(user, 'ADMIN');
    const target = await this.target(user, id);
    this.assertStrong(dto.pin, target.phone);
    const updated = await this.store.updateUser(id, {
      pinHash: hashPin(dto.pin),
      mustChangePin: true,
      failedAttempts: 0,
      lockedUntil: null,
    });
    await this.store.revokeUserSessions(id, new Date().toISOString());
    await this.audit.log(user, 'PIN_RESET', target.name, undefined, meta);
    return publicUser(updated);
  }

  private assertStrong(p: string, phoneNumber: string) {
    const weak = pinWeakness(p, phoneNumber);
    if (weak) throw new ConflictException(`PIN too weak: ${weak}`);
  }

  private async target(user: User, id: string) {
    const target = await this.store.getUser(id);
    if (!target || target.companyId !== user.companyId)
      throw new NotFoundException();
    return target;
  }

  private async assertOwnKiosks(user: User, ids: string[]) {
    const own = new Set(
      (await this.store.listKiosks(user.companyId)).map((k) => k.id),
    );
    if (ids.some((id) => !own.has(id)))
      throw new NotFoundException('unknown point of sale');
  }
}
