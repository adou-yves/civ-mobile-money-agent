import {
  Controller,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Public } from '../auth/auth.guard.js';
import { ABM_STATES } from './abm-health.js';
import { AbmService } from './abm.service.js';
import { AbmOrdersService } from './abm-orders.service.js';
import { ORDER_KINDS } from './abm-store.js';
import { PAY_METHODS } from '../wallets/wallet-gateway.js';

const heartbeatSchema = z.object({
  state: z.enum(ABM_STATES),
  cassettes: z
    .array(
      z.object({
        position: z.int().min(1).max(8),
        denomination: z.int().positive(),
        count: z.int().min(0).max(10_000),
      }),
    )
    .max(8),
  dispensedCounter: z.int().min(0),
  faults: z.array(z.string().max(80)).max(20).default([]),
  doorOpen: z.boolean().default(false),
});
const ackSchema = z.object({
  ok: z.boolean(),
  message: z.string().max(200).optional(),
});

const redeemSchema = z.object({ code: z.string().regex(/^\d{6}$/) });
const completeSchema = z.object({
  ok: z.boolean(),
  amount: z.int().positive().optional(),
  message: z.string().max(200).optional(),
});

const selfStartSchema = z
  .object({
    kind: z.enum(ORDER_KINDS),
    operator: z.string().regex(/^[A-Z0-9_]{2,20}$/),
    msisdn: z
      .string()
      .regex(/^(\+225)?0\d{9}$/)
      .transform((v) => v.slice(-10))
      .optional(),
    qr: z.string().min(4).max(500).optional(),
    amount: z.int().positive().max(10_000_000).optional(),
    payMethod: z.enum(PAY_METHODS).optional(),
    customer: z
      .object({
        idType: z
          .enum(['CNI', 'PASSPORT', 'ATTESTATION', 'CONSULAR_CARD', 'OTHER'])
          .optional(),
        idNumber: z
          .string()
          .trim()
          .regex(
            /^[A-Za-z0-9][A-Za-z0-9 /-]{2,39}$/,
            'ID number: letters, digits, space, / or -',
          )
          .optional(),
      })
      .optional(),
  })
  .refine((d) => d.msisdn || d.qr, 'msisdn or qr required');
const otpSchema = z.object({ otp: z.string().regex(/^\d{4,8}$/) });

type RawRequest = Request & { rawBody?: Buffer };

/**
 * Endpoints called by the machines' gateways, not by people. No user session:
 * every request is signed with the machine's own key (see abm-signature.ts).
 */
@Public()
@Controller('abm/gateway')
export class AbmGatewayController {
  constructor(
    private readonly abm: AbmService,
    private readonly orders: AbmOrdersService,
  ) {}

  private async machine(
    req: RawRequest,
    h: Record<string, string | undefined>,
  ) {
    const body = req.rawBody?.toString('utf8') ?? '';
    return this.abm.authenticate(
      h['x-abm-serial'] ?? '',
      h['x-abm-timestamp'] ?? '',
      body,
      h['x-abm-signature'] ?? '',
    );
  }

  private parse<T>(schema: z.ZodType<T>, req: RawRequest): T {
    const r = schema.safeParse(req.body);
    if (!r.success) throw new BadRequestException(z.prettifyError(r.error));
    return r.data;
  }

  /** Every minute: state, cassettes, dispensed counter, faults. Answers with commands to run. */
  @Post('heartbeat')
  @HttpCode(200)
  async heartbeat(
    @Req() req: RawRequest,
    @Headers() h: Record<string, string>,
  ) {
    const device = await this.machine(req, h);
    return this.abm.heartbeat(device, this.parse(heartbeatSchema, req));
  }

  @Post('commands/:id/ack')
  @HttpCode(200)
  async ack(
    @Req() req: RawRequest,
    @Headers() h: Record<string, string>,
    @Param('id') id: string,
  ) {
    const device = await this.machine(req, h);
    const dto = this.parse(ackSchema, req);
    return this.abm.acknowledge(device, id, dto.ok, dto.message);
  }

  /** The customer typed an agent's code: answers with what to take or pay. */
  @Post('orders/redeem')
  @HttpCode(200)
  async redeem(@Req() req: RawRequest, @Headers() h: Record<string, string>) {
    const device = await this.machine(req, h);
    return this.orders.redeem(device, this.parse(redeemSchema, req).code);
  }

  /** The machine took (deposit) or paid (withdrawal) the notes, or could not. */
  @Post('orders/:id/complete')
  @HttpCode(200)
  async complete(
    @Req() req: RawRequest,
    @Headers() h: Record<string, string>,
    @Param('id') id: string,
  ) {
    const device = await this.machine(req, h);
    return this.orders.complete(device, id, this.parse(completeSchema, req));
  }

  /**
   * Self-service: the customer identifies at the machine (number typed or
   * wallet QR scanned) and chooses a deposit or a withdrawal.
   */
  @Post('self/start')
  @HttpCode(200)
  async selfStart(
    @Req() req: RawRequest,
    @Headers() h: Record<string, string>,
  ) {
    const device = await this.machine(req, h);
    return this.orders.selfStart(device, this.parse(selfStartSchema, req));
  }

  /** Self-service withdrawal: has the customer paid yet? */
  @Post('self/:id/status')
  @HttpCode(200)
  async selfStatus(
    @Req() req: RawRequest,
    @Headers() h: Record<string, string>,
    @Param('id') id: string,
  ) {
    const device = await this.machine(req, h);
    return this.orders.selfStatus(device, id);
  }

  /** Self-service withdrawal paid by SMS code: the code typed at the machine. */
  @Post('self/:id/otp')
  @HttpCode(200)
  async selfOtp(
    @Req() req: RawRequest,
    @Headers() h: Record<string, string>,
    @Param('id') id: string,
  ) {
    const device = await this.machine(req, h);
    return this.orders.selfOtp(device, id, this.parse(otpSchema, req).otp);
  }

  @Post('self/:id/cancel')
  @HttpCode(200)
  async selfCancel(
    @Req() req: RawRequest,
    @Headers() h: Record<string, string>,
    @Param('id') id: string,
  ) {
    const device = await this.machine(req, h);
    return this.orders.selfCancel(device, id);
  }
}
