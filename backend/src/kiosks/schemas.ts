import { z } from 'zod';
import { ASSET_ACCOUNTS, OPERATION_TYPES, OPERATORS } from '../domain/types.js';

const xof = z.number().int().positive().max(100_000_000);

export const createKioskSchema = z.object({
  code: z
    .string()
    .regex(/^[A-Z0-9-]{3,20}$/, 'upper-case code, e.g. ABJ-PLA-01'),
  name: z.string().min(1).max(120),
  region: z.string().min(1).max(80),
  commune: z.string().min(1).max(80),
});

export const operationSchema = z.object({
  clientId: z.uuid(),
  type: z.enum(OPERATION_TYPES),
  amount: xof,
  operator: z.enum(OPERATORS).optional(),
  operatorRef: z.string().max(64).optional(),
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
  occurredAt: z.iso.datetime({ offset: true }),
  /** Ignored: the server records the signed-in user. */
  recordedBy: z.string().optional(),
});

export const syncBatchSchema = z.object({
  operations: z.array(operationSchema).min(1).max(500),
});

const counted = Object.fromEntries(
  ASSET_ACCOUNTS.map((a) => [a, z.number().int().min(0).optional()]),
);
export const reconciliationSchema = z.object({
  counted: z.object(
    counted as Record<
      (typeof ASSET_ACCOUNTS)[number],
      z.ZodOptional<z.ZodNumber>
    >,
  ),
  post: z.boolean().default(false),
});

export type CreateKioskDto = z.infer<typeof createKioskSchema>;
export type OperationDto = z.infer<typeof operationSchema>;
export type ReconciliationDto = z.infer<typeof reconciliationSchema>;
