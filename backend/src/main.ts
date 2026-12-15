import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { assertProductionSafe } from './env.js';
import { configureApp } from './setup.js';

async function bootstrap() {
  // Refuses demo settings, simulators and weak secrets when NODE_ENV=production.
  assertProductionSafe();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });
  // Local demo only (WEB_DIR): serve the built web app from the same server,
  // registered before the API's strict headers, which would block a web page.
  if (process.env.WEB_DIR) app.useStaticAssets(process.env.WEB_DIR);
  configureApp(app);
  app.enableCors({
    origin: process.env.CORS_ORIGIN?.split(',').map((o) => o.trim()) ?? false,
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
