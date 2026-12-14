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
import { AuditService } from '../auth/audit.service.js';
import { CurrentUser, RequestInfo } from '../auth/auth.guard.js';
import { PLATFORM_CODE, PLATFORM_KINDS } from '../domain/types.js';
import { LedgerStore } from '../store/ledger-store.js';
import type { User } from '../store/ledger-store.js';

const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'colour like #FF7900');
const createSchema = z.object({
  code: z
    .string()
    .regex(PLATFORM_CODE, '2 to 12 upper-case letters or digits, e.g. ABM'),
  name: z.string().min(1).max(60),
  color,
  kind: z.enum(PLATFORM_KINDS).default('MOBILE_MONEY'),
});
const updateSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  color: color.optional(),
  active: z.boolean().optional(),
});

/**
 * The platforms served at the points (Orange Money, MTN MoMo, Moov Money, Wave, ABM...).
 * Head office adds or switches them off; a platform's code and kind never change
 * because ledger accounts are named after them. A switched-off platform keeps its history.
 */
@Controller('platforms')
export class PlatformsController {
  constructor(
    private readonly store: LedgerStore,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@CurrentUser() user: User) {
    return (await this.store.listPlatforms(user.companyId)).filter(
      (p) => p.active || user.role === 'ADMIN',
    );
  }

  @Post()
  async create(
    @CurrentUser() user: User,
    @Body({ schema: createSchema }) dto: z.infer<typeof createSchema>,
    @RequestInfo() meta: { ip?: string },
  ) {
    assertRole(user, 'ADMIN');
    const existing = await this.store.listPlatforms(user.companyId);
    if (existing.some((p) => p.code === dto.code))
      throw new ConflictException(`platform ${dto.code} exists`);
    const p = await this.store.upsertPlatform({
      ...dto,
      companyId: user.companyId,
      active: true,
    });
    await this.audit.log(user, 'PLATFORM_CREATED', dto.code, dto, meta);
    return p;
  }

  @Patch(':code')
  async update(
    @CurrentUser() user: User,
    @Param('code', { schema: z.string().regex(PLATFORM_CODE) }) code: string,
    @Body({ schema: updateSchema }) dto: z.infer<typeof updateSchema>,
    @RequestInfo() meta: { ip?: string },
  ) {
    assertRole(user, 'ADMIN');
    const p = (await this.store.listPlatforms(user.companyId)).find(
      (x) => x.code === code,
    );
    if (!p) throw new NotFoundException(`platform ${code} not found`);
    const updated = await this.store.upsertPlatform({ ...p, ...dto });
    await this.audit.log(user, 'PLATFORM_UPDATED', code, dto, meta);
    return updated;
  }
}
