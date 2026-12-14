import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Balances, applyPostings, emptyBalances } from '../domain/ledger.js';
import { LedgerEntry, OperationInput, Posting } from '../domain/types.js';

export interface Kiosk {
  id: string;
  name: string;
  ownerId: string;
  commune?: string;
}

export interface StoredOperation extends OperationInput {
  kioskId: string;
  commissionEstimate: number;
  kycRequired: boolean;
}

/**
 * Persistence boundary. The scaffold ships an in-memory implementation so the
 * API runs with no database; `db/migrations/001_init.sql` holds the PostgreSQL
 * schema the production implementation will use. Keep every write behind this
 * interface so the swap touches nothing else.
 */
export abstract class LedgerStore {
  abstract createKiosk(k: Omit<Kiosk, 'id'>): Promise<Kiosk>;
  abstract getKiosk(id: string): Promise<Kiosk | undefined>;
  abstract listKiosks(ownerId?: string): Promise<Kiosk[]>;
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
}

@Injectable()
export class InMemoryLedgerStore extends LedgerStore {
  private kiosks = new Map<string, Kiosk>();
  private ops = new Map<string, StoredOperation[]>();
  private entries = new Map<string, LedgerEntry[]>();

  async createKiosk(k: Omit<Kiosk, 'id'>): Promise<Kiosk> {
    const kiosk = { ...k, id: randomUUID() };
    this.kiosks.set(kiosk.id, kiosk);
    return kiosk;
  }
  async getKiosk(id: string) {
    return this.kiosks.get(id);
  }
  async listKiosks(ownerId?: string) {
    return [...this.kiosks.values()].filter(
      (k) => !ownerId || k.ownerId === ownerId,
    );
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
