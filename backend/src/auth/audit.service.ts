import { Injectable } from '@nestjs/common';
import { LedgerStore } from '../store/ledger-store.js';
import type { User } from '../store/ledger-store.js';

export interface RequestMeta {
  ip?: string;
}

/** Append-only journal of who did what, readable by head office. */
@Injectable()
export class AuditService {
  constructor(private readonly store: LedgerStore) {}

  log(
    actor: Pick<User, 'id' | 'companyId'> | { id: null; companyId: string },
    action: string,
    target?: string,
    details?: Record<string, unknown>,
    meta?: RequestMeta,
  ) {
    return this.store.audit({
      at: new Date().toISOString(),
      companyId: actor.companyId,
      userId: actor.id,
      action,
      target,
      ip: meta?.ip,
      details,
    });
  }
}
