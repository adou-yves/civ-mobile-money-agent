import { Controller, Get, Inject } from '@nestjs/common';
import { AbmOrdersService } from './abm/abm-orders.service.js';
import { Public } from './auth/auth.guard.js';
import { BUSINESS_CONFIG, type BusinessConfig } from './config.js';

/**
 * What the apps and the GAB screen need to adapt before sign-in: which
 * edition runs (agents + GABs, or GABs only), whether agents may touch cash,
 * and the self-service limits. Nothing secret.
 */
@Controller('config')
export class ConfigController {
  constructor(
    private readonly orders: AbmOrdersService,
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  @Public()
  @Get()
  get() {
    return {
      edition: this.config.edition,
      cashPolicy: this.config.cashPolicy,
      selfMax: this.orders.selfMax,
      selfMaxNoId: this.orders.selfMaxNoId,
      selfIdAtMachine: this.config.selfIdAtMachine,
      kycIdFrom: this.config.kyc.idRequiredFromXof,
      currency: 'XOF',
    };
  }
}
