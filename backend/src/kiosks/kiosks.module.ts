import { Module } from '@nestjs/common';
import { AbmGatewayController } from '../abm/abm-gateway.controller.js';
import { AbmController } from '../abm/abm.controller.js';
import { AbmOrdersController } from '../abm/abm-orders.controller.js';
import { AbmOrdersService } from '../abm/abm-orders.service.js';
import { AbmService } from '../abm/abm.service.js';
import { AbmSimulator } from '../abm/abm-simulator.js';
import { AbmStore, InMemoryAbmStore } from '../abm/abm-store.js';
import { APP_GUARD } from '@nestjs/core';
import { AuthController } from '../auth/auth.controller.js';
import { AuditService } from '../auth/audit.service.js';
import { AuthGuard } from '../auth/auth.guard.js';
import { AuthService } from '../auth/auth.service.js';
import { PlatformsController } from '../platforms/platforms.controller.js';
import { BUSINESS_CONFIG, loadBusinessConfig } from '../config.js';
import { envChoice } from '../env.js';
import { ConfigController } from '../config.controller.js';
import { DemoSeeder } from '../demo/seed.js';
import { NetworkController } from '../network/network.controller.js';
import { NetworkService } from '../network/network.service.js';
import { InMemoryLedgerStore, LedgerStore } from '../store/ledger-store.js';
import {
  SimulatedWalletGateway,
  WalletGateway,
} from '../wallets/wallet-gateway.js';
import { UsersController } from '../users/users.controller.js';
import { KiosksController } from './kiosks.controller.js';
import { KiosksService } from './kiosks.service.js';

@Module({
  controllers: [
    AbmController,
    AbmGatewayController,
    AbmOrdersController,
    AuthController,
    ConfigController,
    KiosksController,
    NetworkController,
    PlatformsController,
    UsersController,
  ],
  providers: [
    AbmService,
    AbmOrdersService,
    AbmSimulator,
    { provide: AbmStore, useClass: InMemoryAbmStore },
    AuthService,
    AuditService,
    KiosksService,
    NetworkService,
    DemoSeeder,
    { provide: LedgerStore, useClass: InMemoryLedgerStore },
    { provide: BUSINESS_CONFIG, useFactory: loadBusinessConfig },
    // Demo: simulated operators. Production: one adapter per operator or aggregator.
    // Only the simulator exists until the operator APIs (Orange, MTN, Moov, Wave)
    // are contracted; WALLET_GATEWAY names the implementation to use.
    {
      provide: WalletGateway,
      useFactory: () => {
        envChoice('WALLET_GATEWAY', ['simulated'], 'simulated');
        return new SimulatedWalletGateway();
      },
    },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class KiosksModule {}
