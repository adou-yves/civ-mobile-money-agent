import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RequestInfo } from '../auth/auth.guard.js';
import type { RequestMeta } from '../auth/audit.service.js';
import { ASSET_ACCOUNT } from '../domain/types.js';
import type { User } from '../store/ledger-store.js';
import { NetworkService } from './network.service.js';
import type { TransferDto } from './network.service.js';

const dayQuery = z.object({ day: z.iso.date() });
const transferSchema = z.object({
  clientId: z.uuid(),
  fromKioskId: z.uuid(),
  toKioskId: z.uuid(),
  account: z.string().regex(ASSET_ACCOUNT),
  amount: z.number().int().positive().max(100_000_000),
  note: z.string().max(200).optional(),
});

/** Head office only. */
@Controller()
export class NetworkController {
  constructor(private readonly network: NetworkService) {}

  @Get('network/dashboard')
  dashboard(
    @CurrentUser() user: User,
    @Query({ schema: dayQuery }) q: { day: string },
  ) {
    return this.network.dashboard(user, q.day);
  }

  @Post('transfers')
  transfer(
    @CurrentUser() user: User,
    @Body({ schema: transferSchema }) dto: TransferDto,
    @RequestInfo() meta: RequestMeta,
  ) {
    return this.network.transfer(user, dto, meta);
  }

  @Get('transfers')
  transfers(
    @CurrentUser() user: User,
    @Query({ schema: dayQuery }) q: { day: string },
  ) {
    return this.network.transfers(user, q.day);
  }
}
