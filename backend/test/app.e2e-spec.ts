import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/setup.js';

describe('Kiosk API (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const at = '2026-12-14T09:00:00Z';
  const base = { occurredAt: at, recordedBy: 'agent-1' };

  it('runs a day at the counter: fund, serve, retry offline, reconcile', async () => {
    const server = app.getHttpServer();
    const kiosk = await request(server)
      .post('/v1/kiosks')
      .send({ name: 'Kiosque Adjamé 1', ownerId: 'owner-1' })
      .expect(201);
    const id = kiosk.body.id as string;

    await request(server)
      .post(`/v1/kiosks/${id}/operations`)
      .send({
        ...base,
        clientId: randomUUID(),
        type: 'CAPITAL_DEPOSIT',
        amount: 200_000,
      })
      .expect(201);
    await request(server)
      .post(`/v1/kiosks/${id}/operations`)
      .send({
        ...base,
        clientId: randomUUID(),
        type: 'CAPITAL_DEPOSIT',
        amount: 300_000,
        operator: 'ORANGE',
      })
      .expect(201);

    const cashIn = {
      ...base,
      clientId: randomUUID(),
      type: 'CASH_IN',
      amount: 25_000,
      operator: 'ORANGE',
      customer: { phone: '0707070707' },
    };
    await request(server)
      .post(`/v1/kiosks/${id}/operations`)
      .send(cashIn)
      .expect(201);
    // Same clientId again (offline retry) is accepted once only.
    const retry = await request(server)
      .post(`/v1/kiosks/${id}/operations`)
      .send(cashIn)
      .expect(201);
    expect(retry.body.status).toBe('duplicate');

    // Large cash-out without ID is refused.
    await request(server)
      .post(`/v1/kiosks/${id}/operations`)
      .send({
        ...base,
        clientId: randomUUID(),
        type: 'CASH_OUT',
        amount: 150_000,
        operator: 'ORANGE',
        customer: { phone: '0707070707' },
      })
      .expect(422);

    // Cash-out larger than the drawer is refused.
    await request(server)
      .post(`/v1/kiosks/${id}/operations`)
      .send({
        ...base,
        clientId: randomUUID(),
        type: 'CASH_OUT',
        amount: 90_000,
        operator: 'ORANGE',
        customer: { phone: '0707070707' },
      })
      .expect(201);
    await request(server)
      .post(`/v1/kiosks/${id}/operations`)
      .send({
        ...base,
        clientId: randomUUID(),
        type: 'CASH_OUT',
        amount: 95_000,
        operator: 'ORANGE',
        customer: { phone: '0707070707', idType: 'CNI', idNumber: 'CI123' },
      })
      .expect(201);
    await request(server)
      .post(`/v1/kiosks/${id}/operations`)
      .send({
        ...base,
        clientId: randomUUID(),
        type: 'CASH_OUT',
        amount: 50_000,
        operator: 'ORANGE',
        customer: { phone: '0707070707' },
      })
      .expect(422);

    const summary = await request(server)
      .get(`/v1/kiosks/${id}/summary`)
      .expect(200);
    expect(summary.body.balances.CASH).toBe(200_000 + 25_000 - 90_000 - 95_000);
    expect(summary.body.balances.FLOAT_ORANGE).toBe(
      300_000 - 25_000 + 90_000 + 95_000,
    );

    const recon = await request(server)
      .post(`/v1/kiosks/${id}/reconciliation`)
      .send({ counted: { CASH: 39_500, FLOAT_ORANGE: 460_000 }, post: true })
      .expect(200);
    expect(recon.body.totalVariance).toBe(-500);
    const after = await request(server)
      .get(`/v1/kiosks/${id}/summary`)
      .expect(200);
    expect(after.body.balances.CASH).toBe(39_500);

    const report = await request(server)
      .get(`/v1/kiosks/${id}/reports/daily?day=2026-12-14`)
      .expect(200);
    expect(report.body.byOperator.ORANGE.cashOut).toBe(185_000);
  });

  it('rejects malformed operations', async () => {
    const server = app.getHttpServer();
    const kiosk = await request(server)
      .post('/v1/kiosks')
      .send({ name: 'K', ownerId: 'o' })
      .expect(201);
    await request(server)
      .post(`/v1/kiosks/${kiosk.body.id}/operations`)
      .send({ ...base, clientId: 'not-a-uuid', type: 'CASH_IN', amount: 10.5 })
      .expect(400);
  });
});
