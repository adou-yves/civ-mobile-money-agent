import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RequestInfo } from '../auth/auth.guard.js';
import type { RequestMeta as Meta } from '../auth/audit.service.js';
import { PLATFORM_CODE } from '../domain/types.js';
import type { User } from '../store/ledger-store.js';
import { AbmService } from './abm.service.js';
import { ABM_COMMANDS } from './abm-store.js';

const idParam = z.uuid();
const registerSchema = z.object({
  kioskId: z.uuid(),
  platformCode: z.string().regex(PLATFORM_CODE),
  serial: z
    .string()
    .regex(/^[A-Za-z0-9-]{4,40}$/, '4 to 40 letters, digits or -'),
  model: z.string().min(1).max(60),
});
const enabledSchema = z.object({ enabled: z.boolean() });
const commandSchema = z.object({ type: z.enum(ABM_COMMANDS) });

/** The company's ABMs: live status for everyone, registration and commands for head office. */
@Controller('abm/devices')
export class AbmController {
  constructor(private readonly abm: AbmService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.abm.list(user);
  }

  @Get(':id')
  detail(
    @CurrentUser() user: User,
    @Param('id', { schema: idParam }) id: string,
  ) {
    return this.abm.detail(user, id);
  }

  /** Admin: connect a machine; the answer carries its key, shown only once. */
  @Post()
  register(
    @CurrentUser() user: User,
    @Body({ schema: registerSchema }) dto: z.infer<typeof registerSchema>,
    @RequestInfo() meta: Meta,
  ) {
    return this.abm.register(user, dto, meta);
  }

  @Post(':id/rotate-key')
  @HttpCode(200)
  rotate(
    @CurrentUser() user: User,
    @Param('id', { schema: idParam }) id: string,
    @RequestInfo() meta: Meta,
  ) {
    return this.abm.rotateKey(user, id, meta);
  }

  @Patch(':id')
  enable(
    @CurrentUser() user: User,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: enabledSchema }) dto: z.infer<typeof enabledSchema>,
    @RequestInfo() meta: Meta,
  ) {
    return this.abm.setEnabled(user, id, dto.enabled, meta);
  }

  /** Admin: put the machine out of / back in service, or ask for a fresh status. */
  @Post(':id/commands')
  command(
    @CurrentUser() user: User,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: commandSchema }) dto: z.infer<typeof commandSchema>,
    @RequestInfo() meta: Meta,
  ) {
    return this.abm.command(user, id, dto.type, meta);
  }
}
