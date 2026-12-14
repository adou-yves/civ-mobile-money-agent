import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Balances, applyPostings, emptyBalances } from '../domain/ledger.js';
import { LedgerEntry, OperationInput, Posting } from '../domain/types.js';

export interface Company {
  id: string;
  name: string;
}

/** A point of sale (kiosk) of the company. */
export interface Kiosk {
  id: string;
  companyId: string;
  /** Short code printed on the kiosk, e.g. ABJ-PLA-01. */
  code: string;
  name: string;
  /** Administrative region or district, e.g. Abidjan, Gbêkê, San-Pédro. */
  region: string;
  /** City or commune, e.g. Plateau, Yopougon, Bouaké. */
  commune: string;
}

export const ROLES = ['ADMIN', 'SUPERVISOR', 'AGENT'] as const;
export type Role = (typeof ROLES)[number];

export interface User {
  id: string;
  companyId: string;
  name: string;
  phone: string;
  pinHash: string;
  role: Role;
  /** SUPERVISOR: the regions they oversee. */
  regions: string[];
  /** AGENT: the points of sale they work at. */
  kioskIds: string[];
  active: boolean;
}

export interface StoredOperation extends OperationInput {
  kioskId: string;
  commissionEstimate: number;
  kycRequired: boolean;
}

export interface Transfer {
  clientId: string;
  companyId: string;
  fromKioskId: string;
  toKioskId: string;
  account: string;
  amount: number;
  requestedBy: string;
  createdAt: string;
  note?: string;
}

/**
 * Persistence boundary. The scaffold ships an in-memory implementation so the
 * API runs with no database; `db/migrations/` holds the PostgreSQL schema the
 * production implementation will use. Keep every write behind this interface
 * so the swap touches nothing else.
 */
export abstract class LedgerStore {
  abstract createCompany(c: Omit<Company, 'id'>): Promise<Company>;
  abstract getCompany(id: string): Promise<Company | undefined>;

  abstract createUser(u: Omit<User, 'id'>): Promise<User>;
  abstract getUser(id: string): Promise<User | undefined>;
  abstract findUserByPhone(phone: string): Promise<User | undefined>;
  abstract listUsers(companyId: string): Promise<User[]>;
  abstract updateUser(
    id: string,
    patch: Partial<Omit<User, 'id' | 'companyId'>>,
  ): Promise<User>;

  abstract createKiosk(k: Omit<Kiosk, 'id'>): Promise<Kiosk>;
  abstract getKiosk(id: string): Promise<Kiosk | undefined>;
  abstract listKiosks(companyId: string): Promise<Kiosk[]>;

  abstract findOperation(
    kioskId: string,
    clientId: string,
  ): Promise<StoredOperation | undefined>;
  abstract findByOperatorRef(
    kioskId: string,
    operatorRef: string,
  ): Promise<StoredOperation | undefined>;
  /** Saves the operation and its ledger entry atomically. */
  abstract recordOperation(
    op: StoredOperation,
    postings: Posting[],
  ): Promise<LedgerEntry>;
  abstract postAdjustment(
    kioskId: string,
    postings: Posting[],
    memo: string,
  ): Promise<LedgerEntry>;
  abstract balances(kioskId: string): Promise<Balances>;
  abstract listOperations(
    kioskId: string,
    from?: string,
    to?: string,
  ): Promise<StoredOperation[]>;

  abstract findTransfer(
    companyId: string,
    clientId: string,
  ): Promise<Transfer | undefined>;
  /** Saves the transfer and both kiosks' ledger entries atomically. */
  abstract recordTransfer(
    t: Transfer,
    from: Posting[],
    to: Posting[],
  ): Promise<void>;
  abstract listTransfers(
    companyId: string,
    from?: string,
    to?: string,
  ): Promise<Transfer[]>;
}

@Injectable()
export class InMemoryLedgerStore extends LedgerStore {
  private companies = new Map<string, Company>();
  private users = new Map<string, User>();
  private kiosks = new Map<string, Kiosk>();
  private ops = new Map<string, StoredOperation[]>();
  private entries = new Map<string, LedgerEntry[]>();
  private transfers: Transfer[] = [];

  async createCompany(c: Omit<Company, 'id'>) {
    const company = { ...c, id: randomUUID() };
    this.companies.set(company.id, company);
    return company;
  }
  async getCompany(id: string) {
    return this.companies.get(id);
  }

  async createUser(u: Omit<User, 'id'>) {
    const user = { ...u, id: randomUUID() };
    this.users.set(user.id, user);
    return user;
  }
  async getUser(id: string) {
    return this.users.get(id);
  }
  async findUserByPhone(phone: string) {
    return [...this.users.values()].find((u) => u.phone === phone);
  }
  async listUsers(companyId: string) {
    return [...this.users.values()].filter((u) => u.companyId === companyId);
  }
  async updateUser(id: string, patch: Partial<Omit<User, 'id' | 'companyId'>>) {
    const user = { ...this.users.get(id)!, ...patch };
    this.users.set(id, user);
    return user;
  }

  async createKiosk(k: Omit<Kiosk, 'id'>) {
    const kiosk = { ...k, id: randomUUID() };
    this.kiosks.set(kiosk.id, kiosk);
    return kiosk;
  }
  async getKiosk(id: string) {
    return this.kiosks.get(id);
  }
  async listKiosks(companyId: string) {
    return [...this.kiosks.values()]
      .filter((k) => k.companyId === companyId)
      .sort((a, b) => a.code.localeCompare(b.code));
  }

  async findOperation(kioskId: string, clientId: string) {
    return this.ops.get(kioskId)?.find((o) => o.clientId === clientId);
  }
  async findByOperatorRef(kioskId: string, operatorRef: string) {
    return this.ops.get(kioskId)?.find((o) => o.operatorRef === operatorRef);
  }
  async recordOperation(op: StoredOperation, postings: Posting[]) {
    this.ops.set(op.kioskId, [...(this.ops.get(op.kioskId) ?? []), op]);
    return this.addEntry(op.kioskId, op.clientId, postings, op.type);
  }
  async postAdjustment(kioskId: string, postings: Posting[], memo: string) {
    return this.addEntry(kioskId, randomUUID(), postings, memo);
  }
  async balances(kioskId: string) {
    return (this.entries.get(kioskId) ?? []).reduce(
      (b, e) => applyPostings(b, e.postings),
      emptyBalances(),
    );
  }
  async listOperations(kioskId: string, from?: string, to?: string) {
    return (this.ops.get(kioskId) ?? []).filter(
      (o) => (!from || o.occurredAt >= from) && (!to || o.occurredAt < to),
    );
  }

  async findTransfer(companyId: string, clientId: string) {
    return this.transfers.find(
      (t) => t.companyId === companyId && t.clientId === clientId,
    );
  }
  async recordTransfer(t: Transfer, from: Posting[], to: Posting[]) {
    this.transfers.push(t);
    this.addEntry(t.fromKioskId, t.clientId, from, 'TRANSFER_OUT');
    this.addEntry(t.toKioskId, t.clientId, to, 'TRANSFER_IN');
  }
  async listTransfers(companyId: string, from?: string, to?: string) {
    return this.transfers.filter(
      (t) =>
        t.companyId === companyId &&
        (!from || t.createdAt >= from) &&
        (!to || t.createdAt < to),
    );
  }

  private addEntry(
    kioskId: string,
    operationClientId: string,
    postings: Posting[],
    memo: string,
  ) {
    const entry: LedgerEntry = {
      id: randomUUID(),
      kioskId,
      operationClientId,
      postings,
      memo,
      createdAt: new Date().toISOString(),
    };
    this.entries.set(kioskId, [...(this.entries.get(kioskId) ?? []), entry]);
    return entry;
  }
}
