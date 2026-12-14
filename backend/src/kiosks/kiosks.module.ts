import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthController } from '../auth/auth.controller.js';
import { AuditService } from '../auth/audit.service.js';
import { AuthGuard } from '../auth/auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import { PlatformsController } from '../platforms/platforms.controller.js';
import { BUSINESS_CONFIG, loadBusinessConfig } from '../config.js';
import { DemoSeeder } from '../demo/seed.js';
import { NetworkController } from '../network/network.controller.js';
import { NetworkService } from '../network/network.service.js';
import { InMemoryLedgerStore, LedgerStore } from '../store/ledger-store.js';
import { UsersController } from '../users/users.controller.js';
import { KiosksController } from './kiosks.controller.js';
import { KiosksService } from './kiosks.service.js';

@Module({
  controllers: [
    AuthController,
    KiosksController,
    NetworkController,
    PlatformsController,
    UsersController,
  ],
  providers: [
    AuthService,
    AuditService,
    KiosksService,
    NetworkService,
    DemoSeeder,
    { provide: LedgerStore, useClass: InMemoryLedgerStore },
    { provide: BUSINESS_CONFIG, useFactory: loadBusinessConfig },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class KiosksModule {}
