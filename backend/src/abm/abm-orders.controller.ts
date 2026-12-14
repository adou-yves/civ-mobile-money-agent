import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RequestInfo } from '../auth/auth.guard.js';
import type { RequestMeta as Meta } from '../auth/audit.service.js';
import { PLATFORM_CODE } from '../domain/types.js';
import type { User } from '../store/ledger-store.js';
import { AbmOrdersService } from './abm-orders.service.js';
import type { CreateOrderDto } from './abm-orders.service.js';
import { ORDER_KINDS } from './abm-store.js';
import { PAY_METHODS } from '../wallets/wallet-gateway.js';

const idParam = z.uuid();
const ref = z.string().trim().min(4).max(64);
const createSchema = z.object({
  clientId: z.uuid(),
  kind: z.enum(ORDER_KINDS),
  operator: z.string().regex(PLATFORM_CODE),
  amount: z.int().positive().max(10_000_000),
  operatorRef: ref.optional(),
  payMethod: z.enum(PAY_METHODS).optional(),
  customer: z
    .object({
      phone: z
        .string()
        .regex(/^(\+225)?\d{10}$/, 'Ivorian number, 10 digits')
        .optional(),
      idType: z
        .enum(['CNI', 'PASSPORT', 'ATTESTATION', 'CONSULAR_CARD', 'OTHER'])
        .optional(),
      idNumber: z.string().max(40).optional(),
    })
    .optional(),
});
const sentSchema = z.object({ sentRef: ref });
const otpSchema = z.object({ otp: z.string().regex(/^\d{4,8}$/) });

/**
 * Deposits and withdrawals the customer completes at the point's ABM with a
 * one-time code: the agent prepares them and handles the e-money only.
 */
@Controller('kiosks/:kioskId/machine-orders')
export class AbmOrdersController {
  constructor(private readonly orders: AbmOrdersService) {}

  @Post()
  create(
    @CurrentUser() user: User,
    @Param('kioskId', { schema: idParam }) kioskId: string,
    @Body({ schema: createSchema }) dto: CreateOrderDto,
    @RequestInfo() meta: Meta,
  ) {
    return this.orders.create(user, kioskId, dto, meta);
  }

  @Get()
  list(
    @CurrentUser() user: User,
    @Param('kioskId', { schema: idParam }) kioskId: string,
  ) {
    return this.orders.list(user, kioskId);
  }

  /** Payment methods each wallet offers, self-service limit, automatic transfers. */
  @Get('options')
  options(
    @CurrentUser() user: User,
    @Param('kioskId', { schema: idParam }) kioskId: string,
  ) {
    void user;
    void kioskId;
    return this.orders.options();
  }

  @Get(':id')
  get(
    @CurrentUser() user: User,
    @Param('kioskId', { schema: idParam }) kioskId: string,
    @Param('id', { schema: idParam }) id: string,
  ) {
    return this.orders.get(user, kioskId, id);
  }

  /** Deposit: the agent has sent the e-money; `sentRef` is the operator's reference. */
  @Post(':id/sent')
  @HttpCode(200)
  sent(
    @CurrentUser() user: User,
    @Param('kioskId', { schema: idParam }) kioskId: string,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: sentSchema }) dto: { sentRef: string },
  ) {
    return this.orders.sent(user, kioskId, id, dto.sentRef);
  }

  /** Withdrawal paid by SMS code: the code the customer received from their operator. */
  @Post(':id/otp')
  @HttpCode(200)
  otp(
    @CurrentUser() user: User,
    @Param('kioskId', { schema: idParam }) kioskId: string,
    @Param('id', { schema: idParam }) id: string,
    @Body({ schema: otpSchema }) dto: { otp: string },
  ) {
    return this.orders.otp(user, kioskId, id, dto.otp);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() user: User,
    @Param('kioskId', { schema: idParam }) kioskId: string,
    @Param('id', { schema: idParam }) id: string,
    @RequestInfo() meta: Meta,
  ) {
    return this.orders.cancel(user, kioskId, id, meta);
  }

  /** Withdrawal not paid (code expired or machine failed): a new code. */
  @Post(':id/reissue')
  @HttpCode(200)
  reissue(
    @CurrentUser() user: User,
    @Param('kioskId', { schema: idParam }) kioskId: string,
    @Param('id', { schema: idParam }) id: string,
  ) {
    return this.orders.reissue(user, kioskId, id);
  }
}
