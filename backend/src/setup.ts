import { INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/** Shared by main.ts and the e2e tests so both run the same HTTP setup. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  const http = app.getHttpAdapter().getInstance() as {
    disable?: (s: string) => void;
    set?: (k: string, v: unknown) => void;
  };
  http.disable?.('x-powered-by');
  // Behind a reverse proxy (TLS termination), read the client IP from X-Forwarded-For.
  if (process.env.TRUST_PROXY)
    http.set?.(
      'trust proxy',
      Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY,
    );
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains',
    );
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'",
    );
    // Balances and personal data must not be cached by browsers or proxies.
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
}
