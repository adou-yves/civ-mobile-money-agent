/** Mobile money operators served by a kiosk in Côte d'Ivoire. */
export const OPERATORS = ['ORANGE', 'MTN', 'MOOV', 'WAVE'] as const;
export type Operator = (typeof OPERATORS)[number];

/**
 * Ledger accounts. Kiosk assets are the cash drawer and one e-money float per
 * operator. CAPITAL, INCOME and VARIANCE are the counterparts that keep every
 * entry balanced (double-entry: the amounts of one entry always sum to zero).
 */
export type AssetAccount = 'CASH' | `FLOAT_${Operator}`;
export type Account = AssetAccount | 'CAPITAL' | 'INCOME' | 'VARIANCE';

export const floatAccount = (op: Operator): AssetAccount => `FLOAT_${op}`;
export const ASSET_ACCOUNTS: readonly AssetAccount[] = [
  'CASH',
  ...OPERATORS.map(floatAccount),
];

/** Amounts are whole West African CFA francs (XOF has no minor unit). */
export type Xof = number;

export interface Posting {
  account: Account;
  amount: Xof;
}

export const OPERATION_TYPES = [
  'CASH_IN',
  'CASH_OUT',
  'FLOAT_PURCHASE',
  'CAPITAL_DEPOSIT',
  'CAPITAL_WITHDRAWAL',
  'COMMISSION_RECEIVED',
] as const;
export type OperationType = (typeof OPERATION_TYPES)[number];

export interface Customer {
  phone?: string;
  idType?: 'CNI' | 'PASSPORT' | 'ATTESTATION' | 'CONSULAR_CARD' | 'OTHER';
  idNumber?: string;
}

/** An operation as recorded at the counter. `clientId` is generated on the device so offline retries never double-post. */
export interface OperationInput {
  clientId: string;
  type: OperationType;
  amount: Xof;
  /** Required for every type except CAPITAL_DEPOSIT / CAPITAL_WITHDRAWAL into or out of CASH. */
  operator?: Operator;
  /** Operator transaction reference (from the SMS receipt), used to spot duplicates. */
  operatorRef?: string;
  customer?: Customer;
  occurredAt: string;
  recordedBy: string;
}

export interface LedgerEntry {
  id: string;
  kioskId: string;
  operationClientId: string;
  postings: Posting[];
  createdAt: string;
  memo: string;
}
