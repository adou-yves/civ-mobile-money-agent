import { Injectable, Logger } from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import { envNumber } from '../env.js';

/**
 * How a customer pays e-money to the company (withdrawal at a machine):
 * PROMPT: the operator pushes a request to the customer's phone, who approves
 *   it with their wallet PIN (MTN MoMo "request to pay", Moov through an aggregator).
 * OTP: the customer gets a one-time code by SMS / USSD from the operator and
 *   gives it to the agent or types it at the machine (Orange Money web payment).
 * QR: the machine or the agent shows a payment QR that the customer scans in
 *   their wallet app and approves (Wave checkout, Orange Money / MTN QR).
 */
export const PAY_METHODS = ['PROMPT', 'OTP', 'QR'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

/** What each operator offers today (to confirm in each contract). */
export const METHODS_BY_OPERATOR: Record<string, PayMethod[]> = {
  ORANGE: ['OTP', 'QR'],
  MTN: ['PROMPT', 'QR'],
  MOOV: ['PROMPT'],
  WAVE: ['QR'],
};

/** Wrong SMS codes before the operator refuses the payment. */
export const OTP_TRIES = 3;

export interface Collection {
  id: string;
  operator: string;
  msisdn: string;
  amount: number;
  method: PayMethod;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED';
  /** QR: what the QR encodes (e.g. Wave's wave_launch_url). */
  qrPayload?: string;
  /** Operator's transaction reference once paid. */
  reference?: string;
  failure?: string;
  createdAt: number;
}

export interface Payout {
  status: 'SUCCEEDED' | 'FAILED';
  reference?: string;
  failure?: string;
}

/**
 * The company's link to each wallet operator: take e-money from a customer
 * (collection) and send e-money to a customer (payout). Real adapters call the
 * operators' business APIs or an aggregator with the company's merchant /
 * distributor accounts; the demo uses SimulatedWalletGateway.
 */
export abstract class WalletGateway {
  abstract methods(operator: string): PayMethod[];
  /** Whether deposits can be sent to the customer's wallet automatically. */
  abstract canPayout(operator: string): boolean;
  abstract collect(req: {
    operator: string;
    msisdn: string;
    amount: number;
    method: PayMethod;
    reference: string;
  }): Promise<Collection>;
  /** OTP: the code the customer received. */
  abstract confirmOtp(id: string, otp: string): Promise<Collection>;
  abstract collection(id: string): Promise<Collection | undefined>;
  abstract payout(req: {
    operator: string;
    msisdn: string;
    amount: number;
    /** Idempotency key: a retried payout is never sent twice. */
    reference: string;
  }): Promise<Payout>;
}

/**
 * Demo stand-in for the operators. PROMPT and QR payments are approved by the
 * "customer" after WALLET_SIM_APPROVE_SECONDS; for OTP, the code the customer
 * would receive by SMS is logged and readable through `demoOtp` (demo only).
 * Payouts succeed at once, except to numbers ending in 99 (to show a failure).
 */
@Injectable()
export class SimulatedWalletGateway extends WalletGateway {
  private readonly log = new Logger('WalletGateway');
  private readonly items = new Map<string, Collection>();
  private readonly otps = new Map<string, string>();
  private readonly payouts = new Map<string, Payout>();
  private readonly tries = new Map<string, number>();
  readonly approveMs =
    envNumber('WALLET_SIM_APPROVE_SECONDS', 8, { min: 0, max: 600 }) * 1000;

  methods(operator: string) {
    return METHODS_BY_OPERATOR[operator] ?? ['PROMPT'];
  }

  canPayout(operator: string) {
    return operator in METHODS_BY_OPERATOR;
  }

  async collect(req: {
    operator: string;
    msisdn: string;
    amount: number;
    method: PayMethod;
    reference: string;
  }) {
    const c: Collection = {
      id: randomUUID(),
      ...req,
      status: 'PENDING',
      createdAt: Date.now(),
    };
    if (req.method === 'QR')
      c.qrPayload = `https://pay.demo.ci/${req.operator.toLowerCase()}/${c.id}?amount=${req.amount}`;
    if (req.method === 'OTP') {
      const otp = String(randomInt(0, 1_000_000)).padStart(6, '0');
      this.otps.set(c.id, otp);
      this.log.log(`SMS to ${req.msisdn}: code ${otp} (demo)`);
    }
    this.items.set(c.id, c);
    return { ...c };
  }

  async confirmOtp(id: string, otp: string) {
    const c = this.items.get(id);
    if (!c) throw new Error('unknown payment');
    if (c.status === 'PENDING') {
      if (this.otps.get(id) === otp) {
        c.status = 'SUCCEEDED';
        c.reference = `${c.operator.slice(0, 2)}${Date.now()}`;
      } else {
        // Like the operators: a few tries, then the payment is refused.
        const n = (this.tries.get(id) ?? 0) + 1;
        this.tries.set(id, n);
        c.failure = 'wrong code';
        if (n >= OTP_TRIES) c.status = 'FAILED';
      }
    }
    return { ...c };
  }

  async collection(id: string) {
    const c = this.items.get(id);
    if (!c) return undefined;
    if (
      c.status === 'PENDING' &&
      c.method !== 'OTP' &&
      Date.now() - c.createdAt >= this.approveMs
    ) {
      c.status = 'SUCCEEDED';
      c.reference = `${c.operator.slice(0, 2)}${Date.now()}`;
    }
    return { ...c };
  }

  async payout(req: {
    operator: string;
    msisdn: string;
    amount: number;
    reference: string;
  }) {
    const done = this.payouts.get(req.reference);
    if (done) return done;
    const p: Payout = req.msisdn.endsWith('99')
      ? { status: 'FAILED', failure: 'recipient wallet not found' }
      : {
          status: 'SUCCEEDED',
          reference: `${req.operator.slice(0, 2)}P${Date.now()}`,
        };
    this.payouts.set(req.reference, p);
    return p;
  }

  /** Demo only: the code the customer received by SMS. */
  demoOtp(id: string) {
    return this.otps.get(id);
  }
}

/**
 * Reads a customer's wallet QR (shown in their Orange Money, MTN MoMo, Moov or
 * Wave app) and returns their Ivorian number. Each app encodes its QR its own
 * way, to confirm with each operator; this accepts any payload that carries a
 * 10-digit number, with or without +225 (tel: links, URLs, JSON...).
 */
export function phoneFromQr(payload: string): string | null {
  const m = payload.replace(/[\s.-]/g, '').match(/(?:\+?225)?(0\d{9})(?!\d)/);
  return m ? m[1] : null;
}
