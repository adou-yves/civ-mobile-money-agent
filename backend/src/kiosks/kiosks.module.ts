import { Module } from '@nestjs/common';
import { BUSINESS_CONFIG, loadBusinessConfig } from '../config.js';
import { InMemoryLedgerStore, LedgerStore } from '../store/ledger-store.js';
import { KiosksController } from './kiosks.controller.js';
import { KiosksService } from './kiosks.service.js';

@Module({
  controllers: [KiosksController],
  providers: [
    KiosksService,
    { provide: LedgerStore, useClass: InMemoryLedgerStore },
    { provide: BUSINESS_CONFIG, useFactory: loadBusinessConfig },
  ],
})
export class KiosksModule {}
