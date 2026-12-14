/**
 * A platform served at the points of sale (Orange Money, MTN MoMo, Moov Money,
 * Wave, ABM...). Platforms are configured per company by head office, so the
 * code is a string such as ORANGE or ABM.
 */
export type Operator = string;
export const PLATFORM_CODE = /^[A-Z0-9]{2,12}$/;

/**
 * MOBILE_MONEY: an e-money wallet network; the point holds e-money float.
 * ABM: an Automated Banking Machine (ATM / GAB) hosted at the point; staff load
 * it with cash, customers withdraw from it, and the bank settles what it dispensed.
 */
export const PLATFORM_KINDS = ['MOBILE_MONEY', 'ABM'] as const;
export type PlatformKind = (typeof PLATFORM_KINDS)[number];

/** Platforms every new company starts with. */
export const DEFAULT_PLATFORMS: ReadonlyArray<{
  code: string;
  name: string;
  color: string;
  kind: PlatformKind;
}> = [
  {
    code: 'ORANGE',
    name: 'Orange Money',
    color: '#FF7900',
    kind: 'MOBILE_MONEY',
  },
  { code: 'MTN', name: 'MTN MoMo', color: '#FFCC00', kind: 'MOBILE_MONEY' },
  { code: 'MOOV', name: 'Moov Money', color: '#0066B3', kind: 'MOBILE_MONEY' },
  { code: 'WAVE', name: 'Wave', color: '#1DC8F2', kind: 'MOBILE_MONEY' },
];

/**
 * Ledger accounts. Kiosk assets are the cash drawer, one balance per platform
 * (FLOAT_<CODE>: e-money float for a wallet, or the amount the bank owes for an
 * ABM) and, for an ABM, the cash inside the machine (MACHINE_<CODE>).
 * CAPITAL, INCOME and VARIANCE are the counterparts that keep every entry
 * balanced (double-entry: the amounts of one entry always sum to zero).
 */
export type AssetAccount = 'CASH' | `FLOAT_${string}` | `MACHINE_${string}`;
export type Account = AssetAccount | 'CAPITAL' | 'INCOME' | 'VARIANCE';
export const ASSET_ACCOUNT = /^(CASH|(FLOAT|MACHINE)_[A-Z0-9]{2,12})$/;

export const floatAccount = (op: Operator): AssetAccount => `FLOAT_${op}`;
export const machineAccount = (op: Operator): AssetAccount => `MACHINE_${op}`;
export const isAssetAccount = (a: string): a is AssetAccount =>
  ASSET_ACCOUNT.test(a);
/** The cash drawer, one balance per platform, and the cash inside each ABM. */
export const assetAccounts = (
  platforms: ReadonlyArray<{ code: string; kind: PlatformKind }>,
): AssetAccount[] => [
  'CASH',
  ...platforms.flatMap((p) =>
    p.kind === 'ABM'
      ? [machineAccount(p.code), floatAccount(p.code)]
      : [floatAccount(p.code)],
  ),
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
  'ABM_LOAD',
  'ABM_UNLOAD',
  'ABM_DISPENSED',
  'ABM_REPLENISH',
  'ABM_COLLECT',
] as const;
export type OperationType = (typeof OPERATION_TYPES)[number];

/** Which operation types each kind of platform accepts (capital movements are always allowed). */
export const TYPES_BY_KIND: Record<PlatformKind, readonly OperationType[]> = {
  MOBILE_MONEY: [
    'CASH_IN',
    'CASH_OUT',
    'FLOAT_PURCHASE',
    'COMMISSION_RECEIVED',
    'CAPITAL_DEPOSIT',
    'CAPITAL_WITHDRAWAL',
  ],
  ABM: [
    'ABM_LOAD',
    'ABM_UNLOAD',
    'ABM_DISPENSED',
    'ABM_REPLENISH',
    'ABM_COLLECT',
    'COMMISSION_RECEIVED',
    'CAPITAL_DEPOSIT',
    'CAPITAL_WITHDRAWAL',
  ],
};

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
  /**
   * CASH_IN / CASH_OUT served by the point's ABM instead of the agent: the
   * customer's notes go into, or come out of, the machine (MACHINE_<code>)
   * and the cash drawer is not touched. Set by the server only.
   */
  viaMachine?: Operator;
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
