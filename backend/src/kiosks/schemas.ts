import { z } from 'zod';
import {
  ASSET_ACCOUNT,
  OPERATION_TYPES,
  PLATFORM_CODE,
} from '../domain/types.js';

const xof = z.number().int().positive().max(100_000_000);

export const createKioskSchema = z.object({
  code: z
    .string()
    .regex(/^[A-Z0-9-]{3,20}$/, 'upper-case code, e.g. ABJ-PLA-01'),
  name: z.string().min(1).max(120),
  region: z.string().min(1).max(80),
  commune: z.string().min(1).max(80),
});

export const updateKioskSchema = createKioskSchema
  .partial()
  .extend({ active: z.boolean().optional() });

export const operationSchema = z.object({
  clientId: z.uuid(),
  type: z.enum(OPERATION_TYPES),
  amount: xof,
  operator: z.string().regex(PLATFORM_CODE).optional(),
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
  occurredAt: z.iso.datetime({ offset: true }),
  /** Ignored: the server records the signed-in user. */
  recordedBy: z.string().optional(),
});

export const syncBatchSchema = z.object({
  operations: z.array(operationSchema).min(1).max(500),
});

/** Counted balances per account: CASH, FLOAT_<PLATFORM>, MACHINE_<ABM>. */
export const reconciliationSchema = z.object({
  counted: z.record(z.string().regex(ASSET_ACCOUNT), z.number().int().min(0)),
  post: z.boolean().default(false),
});

export type CreateKioskDto = z.infer<typeof createKioskSchema>;
export type UpdateKioskDto = z.infer<typeof updateKioskSchema>;
export type OperationDto = z.infer<typeof operationSchema>;
export type ReconciliationDto = z.infer<typeof reconciliationSchema>;
