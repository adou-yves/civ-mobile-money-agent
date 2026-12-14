import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../store/ledger-store.js';
import { KiosksService } from './kiosks.service.js';
import type {
  CreateKioskDto,
  OperationDto,
  ReconciliationDto,
} from './schemas.js';
import {
  createKioskSchema,
  operationSchema,
  reconciliationSchema,
  syncBatchSchema,
} from './schemas.js';

const idParam = z.uuid();
const dayQuery = z.object({ day: z.iso.date() });

@Controller('kiosks')
export class KiosksController {
  constructor(private readonly kiosks: KiosksService) {}

  /** Admin only: open a new point of sale. */
  @Post()
  create(
    @CurrentUser() user: User,
    @Body({ schema: createKioskSchema }) dto: CreateKioskDto,
  ) {
    return this.kiosks.createKiosk(user, dto);
  }

  /** Points of sale the signed-in user may see. */
  @Get()
  list(@CurrentUser() user: User) {
    return this.kiosks.listKiosks(user);
  }

  /** Balances per account (cash drawer and each operator float) and low-float alerts. */
  @Get(':id/summary')
  summary(
    @CurrentUser() user: User,
    @Param('id', { schema: idParam }) id: string,
  ) {
    return this.kiosks.summary(user, id);
  }

  @Post(':id/operations')
  record(
    @CurrentUser() user: User,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: operationSchema }) dto: OperationDto,
  ) {
    return this.kiosks.record(user, id, dto);
  }

  @Get(':id/operations')
  operations(
    @CurrentUser() user: User,
    @Param('id', { schema: idParam }) id: string,
    @Query({ schema: dayQuery }) q: { day: string },
  ) {
    return this.kiosks.operations(user, id, q.day);
  }

  /** Offline queue upload from the agent app. */
  @Post(':id/sync')
  @HttpCode(200)
  sync(
    @CurrentUser() user: User,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: syncBatchSchema }) dto: { operations: OperationDto[] },
  ) {
    return this.kiosks.sync(user, id, dto.operations);
  }

  @Post(':id/reconciliation')
  @HttpCode(200)
  reconcile(
    @CurrentUser() user: User,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: reconciliationSchema }) dto: ReconciliationDto,
  ) {
    return this.kiosks.reconcile(user, id, dto.counted, dto.post);
  }

  @Get(':id/reports/daily')
  daily(
    @CurrentUser() user: User,
    @Param('id', { schema: idParam }) id: string,
    @Query({ schema: dayQuery }) q: { day: string },
  ) {
    return this.kiosks.dailyReport(user, id, q.day);
  }
}
