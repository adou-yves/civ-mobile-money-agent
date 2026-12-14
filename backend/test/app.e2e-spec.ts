import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { DEMO_PIN, DEMO_USERS, DemoSeeder } from './../src/demo/seed.js';
import { configureApp } from './../src/setup.js';

const DAY = '2026-12-14';

describe('Kiosk network API (e2e)', () => {
  let app: INestApplication<App>;
  let server: App;

  const login = async (phone: string) => {
    const res = await request(server)
      .post('/v1/auth/login')
      .send({ phone, pin: DEMO_PIN })
      .expect(200);
    return { auth: `Bearer ${res.body.token}`, body: res.body };
  };

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    server = app.getHttpServer();
    await app.get(DemoSeeder).seedDemo(new Date(`${DAY}T12:00:00Z`));
  });

  afterEach(async () => {
    await app.close();
  });

  it('refuses requests without a session and wrong PINs', async () => {
    await request(server).get('/v1/kiosks').expect(401);
    await request(server)
      .post('/v1/auth/login')
      .send({ phone: DEMO_USERS.admin.phone, pin: '0000' })
      .expect(401);
    await request(server).get('/health').expect(200);
  });

  it('scopes points of sale by role', async () => {
    const admin = await login(DEMO_USERS.admin.phone);
    const sup = await login(DEMO_USERS.supervisor.phone);
    const agent = await login(DEMO_USERS.agents[0]);

    const all = await request(server)
      .get('/v1/kiosks')
      .set('authorization', admin.auth)
      .expect(200);
    expect(all.body).toHaveLength(5);
    const abidjan = await request(server)
      .get('/v1/kiosks')
      .set('authorization', sup.auth)
      .expect(200);
    expect(abidjan.body.map((k: { region: string }) => k.region)).toEqual([
      'Abidjan',
      'Abidjan',
      'Abidjan',
    ]);
    const own = await request(server)
      .get('/v1/kiosks')
      .set('authorization', agent.auth)
      .expect(200);
    expect(own.body).toHaveLength(1);

    const bouake = all.body.find(
      (k: { code: string }) => k.code === 'BKE-COM-01',
    );
    await request(server)
      .get(`/v1/kiosks/${bouake.id}/summary`)
      .set('authorization', sup.auth)
      .expect(403);
    await request(server)
      .get(`/v1/kiosks/${bouake.id}/summary`)
      .set('authorization', agent.auth)
      .expect(403);
    await request(server)
      .get('/v1/network/dashboard')
      .query({ day: DAY })
      .set('authorization', agent.auth)
      .expect(403);
  });

  it('runs a counter day for an agent: serve, retry offline, refuse, reconcile', async () => {
    const agent = await login(DEMO_USERS.agents[0]);
    const kioskId = agent.body.user.kioskIds[0] as string;
    const before = (
      await request(server)
        .get(`/v1/kiosks/${kioskId}/summary`)
        .set('authorization', agent.auth)
    ).body.balances;
    const base = {
      occurredAt: `${DAY}T13:00:00Z`,
      customer: { phone: '0707070707' },
    };

    const cashIn = {
      ...base,
      clientId: randomUUID(),
      type: 'CASH_IN',
      amount: 25_000,
      operator: 'ORANGE',
    };
    await request(server)
      .post(`/v1/kiosks/${kioskId}/operations`)
      .set('authorization', agent.auth)
      .send(cashIn)
      .expect(201);
    const retry = await request(server)
      .post(`/v1/kiosks/${kioskId}/operations`)
      .set('authorization', agent.auth)
      .send(cashIn)
      .expect(201);
    expect(retry.body.status).toBe('duplicate');

    // ID required at 100 000 F CFA and above (placeholder threshold).
    await request(server)
      .post(`/v1/kiosks/${kioskId}/operations`)
      .set('authorization', agent.auth)
      .send({
        ...base,
        clientId: randomUUID(),
        type: 'CASH_OUT',
        amount: 150_000,
        operator: 'ORANGE',
      })
      .expect(422);
    // Agents cannot inject capital.
    await request(server)
      .post(`/v1/kiosks/${kioskId}/operations`)
      .set('authorization', agent.auth)
      .send({
        ...base,
        clientId: randomUUID(),
        type: 'CAPITAL_DEPOSIT',
        amount: 1_000,
      })
      .expect(403);
    // Cannot pay out more cash than the drawer holds.
    await request(server)
      .post(`/v1/kiosks/${kioskId}/operations`)
      .set('authorization', agent.auth)
      .send({
        ...base,
        clientId: randomUUID(),
        type: 'CASH_OUT',
        amount: 90_000_000,
        operator: 'ORANGE',
      })
      .expect(422);

    const after = (
      await request(server)
        .get(`/v1/kiosks/${kioskId}/summary`)
        .set('authorization', agent.auth)
    ).body.balances;
    expect(after.CASH).toBe(before.CASH + 25_000);
    expect(after.FLOAT_ORANGE).toBe(before.FLOAT_ORANGE - 25_000);

    const recon = await request(server)
      .post(`/v1/kiosks/${kioskId}/reconciliation`)
      .set('authorization', agent.auth)
      .send({
        counted: { CASH: after.CASH - 500, FLOAT_ORANGE: after.FLOAT_ORANGE },
        post: true,
      })
      .expect(200);
    expect(recon.body.totalVariance).toBe(-500);

    const ops = await request(server)
      .get(`/v1/kiosks/${kioskId}/operations`)
      .query({ day: DAY })
      .set('authorization', agent.auth)
      .expect(200);
    expect(ops.body[0].recordedByName).toBe('Awa Koné');
  });

  it('gives head office a network dashboard and moves float between points', async () => {
    const admin = await login(DEMO_USERS.admin.phone);
    const dash = await request(server)
      .get('/v1/network/dashboard')
      .query({ day: DAY })
      .set('authorization', admin.auth)
      .expect(200);
    expect(dash.body.points).toHaveLength(5);
    expect(dash.body.total.operations).toBeGreaterThan(50);
    expect(Object.keys(dash.body.byRegion).sort()).toEqual([
      'Abidjan',
      'Gbêkê',
      'San-Pédro',
    ]);
    // San-Pédro is seeded short of float, so it raises alerts.
    expect(
      dash.body.alerts.some((a: { code: string }) => a.code === 'SPE-POR-01'),
    ).toBe(true);

    const from = dash.body.points.find(
      (p: { kiosk: { code: string } }) => p.kiosk.code === 'ABJ-PLA-01',
    );
    const to = dash.body.points.find(
      (p: { kiosk: { code: string } }) => p.kiosk.code === 'SPE-POR-01',
    );
    const holdingsBefore = dash.body.holdings.FLOAT_WAVE;
    const t = {
      clientId: randomUUID(),
      fromKioskId: from.kiosk.id,
      toKioskId: to.kiosk.id,
      account: 'FLOAT_WAVE',
      amount: 50_000,
    };
    await request(server)
      .post('/v1/transfers')
      .set('authorization', admin.auth)
      .send(t)
      .expect(201);
    const dash2 = await request(server)
      .get('/v1/network/dashboard')
      .query({ day: DAY })
      .set('authorization', admin.auth)
      .expect(200);
    const to2 = dash2.body.points.find(
      (p: { kiosk: { code: string } }) => p.kiosk.code === 'SPE-POR-01',
    );
    expect(to2.balances.FLOAT_WAVE).toBe(to.balances.FLOAT_WAVE + 50_000);
    expect(dash2.body.holdings.FLOAT_WAVE).toBe(holdingsBefore);

    // The Abidjan supervisor cannot move float to a point outside Abidjan.
    const sup = await login(DEMO_USERS.supervisor.phone);
    await request(server)
      .post('/v1/transfers')
      .set('authorization', sup.auth)
      .send({ ...t, clientId: randomUUID() })
      .expect(403);
  });

  it('lets the admin open a point of sale and hire an agent', async () => {
    const admin = await login(DEMO_USERS.admin.phone);
    const k = await request(server)
      .post('/v1/kiosks')
      .set('authorization', admin.auth)
      .send({
        code: 'KOR-CEN-01',
        name: 'Korhogo Centre',
        region: 'Poro',
        commune: 'Korhogo',
      })
      .expect(201);
    await request(server)
      .post('/v1/users')
      .set('authorization', admin.auth)
      .send({
        name: 'Ibrahim Soro',
        phone: '0700000106',
        pin: '5678',
        role: 'AGENT',
        kioskIds: [k.body.id],
      })
      .expect(201);
    const res = await request(server)
      .post('/v1/auth/login')
      .send({ phone: '0700000106', pin: '5678' })
      .expect(200);
    expect(res.body.user.kioskIds).toEqual([k.body.id]);
    expect(res.body.user.pinHash).toBeUndefined();
  });
});
