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

  @Post()
  create(@Body({ schema: createKioskSchema }) dto: CreateKioskDto) {
    return this.kiosks.createKiosk(dto);
  }

  @Get()
  list(@Query('ownerId') ownerId?: string) {
    return this.kiosks.listKiosks(ownerId);
  }

  /** Balances per account (cash drawer and each operator float) and low-float alerts. */
  @Get(':id/summary')
  summary(@Param('id', { schema: idParam }) id: string) {
    return this.kiosks.summary(id);
  }

  @Post(':id/operations')
  record(
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: operationSchema }) dto: OperationDto,
  ) {
    return this.kiosks.record(id, dto);
  }

  /** Offline queue upload from the agent app. */
  @Post(':id/sync')
  @HttpCode(200)
  sync(
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: syncBatchSchema }) dto: { operations: OperationDto[] },
  ) {
    return this.kiosks.sync(id, dto.operations);
  }

  @Post(':id/reconciliation')
  @HttpCode(200)
  reconcile(
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: reconciliationSchema }) dto: ReconciliationDto,
  ) {
    return this.kiosks.reconcile(id, dto.counted, dto.post);
  }

  @Get(':id/reports/daily')
  daily(
    @Param('id', { schema: idParam }) id: string,
    @Query({ schema: dayQuery }) q: { day: string },
  ) {
    return this.kiosks.dailyReport(id, q.day);
  }
}
