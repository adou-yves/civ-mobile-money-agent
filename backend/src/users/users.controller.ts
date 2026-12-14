import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { assertRole } from '../auth/access.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { publicUser } from '../auth/auth.controller.js';
import { hashPin } from '../auth/password.js';
import { LedgerStore, ROLES } from '../store/ledger-store.js';
import type { User } from '../store/ledger-store.js';

const phone = z.string().regex(/^\d{10}$/, 'Ivorian number, 10 digits');
const createUserSchema = z.object({
  name: z.string().min(1).max(120),
  phone,
  pin: z.string().regex(/^\d{4,6}$/),
  role: z.enum(ROLES),
  regions: z.array(z.string()).default([]),
  kioskIds: z.array(z.uuid()).default([]),
});
const updateUserSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  pin: z
    .string()
    .regex(/^\d{4,6}$/)
    .optional(),
  regions: z.array(z.string()).optional(),
  kioskIds: z.array(z.uuid()).optional(),
  active: z.boolean().optional(),
});

/** Staff management, admin only. */
@Controller('users')
export class UsersController {
  constructor(private readonly store: LedgerStore) {}

  @Get()
  async list(@CurrentUser() user: User) {
    assertRole(user, 'ADMIN', 'SUPERVISOR');
    return (await this.store.listUsers(user.companyId)).map(publicUser);
  }

  @Post()
  async create(
    @CurrentUser() user: User,
    @Body({ schema: createUserSchema }) dto: z.infer<typeof createUserSchema>,
  ) {
    assertRole(user, 'ADMIN');
    if (await this.store.findUserByPhone(dto.phone)) {
      throw new ConflictException(
        'a user with this phone number already exists',
      );
    }
    await this.assertOwnKiosks(user, dto.kioskIds);
    const { pin, ...rest } = dto;
    const created = await this.store.createUser({
      ...rest,
      companyId: user.companyId,
      pinHash: hashPin(pin),
      active: true,
    });
    return publicUser(created);
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: User,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: updateUserSchema }) dto: z.infer<typeof updateUserSchema>,
  ) {
    assertRole(user, 'ADMIN');
    const target = await this.store.getUser(id);
    if (!target || target.companyId !== user.companyId)
      throw new NotFoundException();
    if (dto.kioskIds) await this.assertOwnKiosks(user, dto.kioskIds);
    const { pin, ...rest } = dto;
    return publicUser(
      await this.store.updateUser(id, {
        ...rest,
        ...(pin ? { pinHash: hashPin(pin) } : {}),
      }),
    );
  }

  private async assertOwnKiosks(user: User, ids: string[]) {
    const own = new Set(
      (await this.store.listKiosks(user.companyId)).map((k) => k.id),
    );
    if (ids.some((id) => !own.has(id)))
      throw new NotFoundException('unknown point of sale');
  }
}
