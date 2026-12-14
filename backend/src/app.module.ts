import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { KiosksModule } from './kiosks/kiosks.module.js';

@Module({
  imports: [KiosksModule],
  controllers: [HealthController],
})
export class AppModule {}
