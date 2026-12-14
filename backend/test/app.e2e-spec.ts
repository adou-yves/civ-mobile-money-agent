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
      .send({ phone: DEMO_USERS.admin.phone, pin: '000000' })
      .expect(401);
    await request(server).get('/health').expect(200);
  });

  it('has two levels only: head office sees every point, an agent only their own', async () => {
    const admin = await login(DEMO_USERS.admin.phone);
    const agent = await login(DEMO_USERS.agents[0]);
    const all = await request(server)
      .get('/v1/kiosks')
      .set('authorization', admin.auth)
      .expect(200);
    expect(all.body).toHaveLength(5);
    const own = await request(server)
      .get('/v1/kiosks')
      .set('authorization', agent.auth)
      .expect(200);
    expect(own.body).toHaveLength(1);

    const bouake = all.body.find(
      (k: { code: string }) => k.code === 'ABJ-COC-01',
    );
    await request(server)
      .get(`/v1/kiosks/${bouake.id}/summary`)
      .set('authorization', agent.auth)
      .expect(403);
    for (const [method, url] of [
      ['get', `/v1/network/dashboard?day=${DAY}`],
      ['get', '/v1/users'],
      ['get', `/v1/audit?day=${DAY}`],
      ['patch', `/v1/kiosks/${bouake.id}`],
      ['post', '/v1/platforms'],
    ] as const) {
      const req = request(server)[method](url).set('authorization', agent.auth);
      await (
        method === 'get'
          ? req
          : req.send(
              method === 'post'
                ? { code: 'XX', name: 'x', color: '#000000' }
                : { name: 'x' },
            )
      ).expect(403);
    }
  });

  it('locks an account after five wrong PINs and records it in the journal', async () => {
    const phone = DEMO_USERS.agents[1];
    for (let i = 0; i < 5; i++) {
      await request(server)
        .post('/v1/auth/login')
        .send({ phone, pin: '000000' })
        .expect(401);
    }
    // Even the right PIN is refused while locked.
    await request(server)
      .post('/v1/auth/login')
      .send({ phone, pin: DEMO_PIN })
      .expect(423);

    const admin = await login(DEMO_USERS.admin.phone);
    const today = new Date().toISOString().slice(0, 10);
    const journal = await request(server)
      .get('/v1/audit')
      .query({ day: today })
      .set('authorization', admin.auth)
      .expect(200);
    expect(journal.body.map((e: { action: string }) => e.action)).toContain(
      'ACCOUNT_LOCKED',
    );

    // Head office issues a temporary PIN: unlocks, then forces a new PIN.
    const users = await request(server)
      .get('/v1/users')
      .set('authorization', admin.auth)
      .expect(200);
    const yao = users.body.find((u: { phone: string }) => u.phone === phone);
    await request(server)
      .post(`/v1/users/${yao.id}/reset-pin`)
      .set('authorization', admin.auth)
      .send({ pin: '111111' })
      .expect(409);
    await request(server)
      .post(`/v1/users/${yao.id}/reset-pin`)
      .set('authorization', admin.auth)
      .send({ pin: '730518' })
      .expect(200);
    const temp = await request(server)
      .post('/v1/auth/login')
      .send({ phone, pin: '730518' })
      .expect(200);
    expect(temp.body.user.mustChangePin).toBe(true);
    const auth = `Bearer ${temp.body.token}`;
    await request(server)
      .get('/v1/kiosks')
      .set('authorization', auth)
      .expect(403);
    await request(server)
      .post('/v1/auth/change-pin')
      .set('authorization', auth)
      .send({ currentPin: '730518', newPin: '123456' })
      .expect(400);
    const changed = await request(server)
      .post('/v1/auth/change-pin')
      .set('authorization', auth)
      .send({ currentPin: '730518', newPin: '940263' })
      .expect(200);
    await request(server)
      .get('/v1/kiosks')
      .set('authorization', `Bearer ${changed.body.token}`)
      .expect(200);
    // The temporary session was closed when the PIN changed.
    await request(server).get('/v1/me').set('authorization', auth).expect(401);
  });

  it('signs out on logout', async () => {
    const agent = await login(DEMO_USERS.agents[0]);
    await request(server)
      .post('/v1/auth/logout')
      .set('authorization', agent.auth)
      .expect(200);
    await request(server)
      .get('/v1/me')
      .set('authorization', agent.auth)
      .expect(401);
  });

  it('lets head office edit and close a point of sale', async () => {
    const admin = await login(DEMO_USERS.admin.phone);
    const agent = await login(DEMO_USERS.agents[4]);
    const kioskId = agent.body.user.kioskIds[0] as string;
    const edited = await request(server)
      .patch(`/v1/kiosks/${kioskId}`)
      .set('authorization', admin.auth)
      .send({ name: 'Treichville Gare Sud Bis', commune: 'Treichville' })
      .expect(200);
    expect(edited.body).toMatchObject({
      name: 'Treichville Gare Sud Bis',
      commune: 'Treichville',
      code: 'ABJ-TRE-01',
    });
    await request(server)
      .patch(`/v1/kiosks/${kioskId}`)
      .set('authorization', admin.auth)
      .send({ code: 'ABJ-PLA-01' })
      .expect(409);

    await request(server)
      .patch(`/v1/kiosks/${kioskId}`)
      .set('authorization', admin.auth)
      .send({ active: false })
      .expect(200);
    // A closed point disappears from the agent's list and accepts no operation.
    const own = await request(server)
      .get('/v1/kiosks')
      .set('authorization', agent.auth)
      .expect(200);
    expect(own.body).toHaveLength(0);
    await request(server)
      .post(`/v1/kiosks/${kioskId}/operations`)
      .set('authorization', agent.auth)
      .send({
        clientId: randomUUID(),
        type: 'CASH_IN',
        amount: 1_000,
        operator: 'WAVE',
        occurredAt: `${DAY}T13:00:00Z`,
      })
      .expect(422);
    const dash = await request(server)
      .get('/v1/network/dashboard')
      .query({ day: DAY })
      .set('authorization', admin.auth)
      .expect(200);
    expect(dash.body.points).toHaveLength(4);
    expect(dash.body.closedPoints[0].code).toBe('ABJ-TRE-01');
  });

  it('runs an ABM: load, withdrawals dispensed, unload, and platform switch-off', async () => {
    const admin = await login(DEMO_USERS.admin.phone);
    const agent = await login(DEMO_USERS.agents[0]);
    const kioskId = agent.body.user.kioskIds[0] as string;
    expect(agent.body.user.mustChangePin).toBe(false);
    const me = await request(server)
      .get('/v1/me')
      .set('authorization', agent.auth)
      .expect(200);
    expect(me.body.platforms.map((p: { code: string }) => p.code)).toContain(
      'ABM',
    );

    const sum = async () =>
      (
        await request(server)
          .get(`/v1/kiosks/${kioskId}/summary`)
          .set('authorization', agent.auth)
      ).body.balances;
    const before = await sum();
    expect(before.MACHINE_ABM).toBeGreaterThan(0);
    const op = (type: string, amount: number, operator = 'ABM') =>
      request(server)
        .post(`/v1/kiosks/${kioskId}/operations`)
        .set('authorization', agent.auth)
        .send({
          clientId: randomUUID(),
          type,
          amount,
          operator,
          occurredAt: `${DAY}T13:00:00Z`,
        });

    await op('ABM_DISPENSED', 200_000).expect(201);
    await op('ABM_LOAD', 100_000).expect(201);
    await op('ABM_UNLOAD', 50_000).expect(201);
    // ABM operations do not apply to a wallet, and wallet operations do not apply to an ABM.
    await op('ABM_LOAD', 1_000, 'ORANGE').expect(422);
    await op('CASH_IN', 1_000, 'ABM').expect(422);
    // The machine cannot dispense more than it holds.
    await op('ABM_DISPENSED', 90_000_000).expect(422);

    const after = await sum();
    expect(after.MACHINE_ABM).toBe(
      before.MACHINE_ABM - 200_000 + 100_000 - 50_000,
    );
    expect(after.FLOAT_ABM).toBe(before.FLOAT_ABM + 200_000);
    expect(after.CASH).toBe(before.CASH - 100_000 + 50_000);

    // Head office switches the platform off: agents stop seeing and using it.
    await request(server)
      .patch('/v1/platforms/ABM')
      .set('authorization', admin.auth)
      .send({ active: false })
      .expect(200);
    const me2 = await request(server)
      .get('/v1/me')
      .set('authorization', agent.auth)
      .expect(200);
    expect(
      me2.body.platforms.map((p: { code: string }) => p.code),
    ).not.toContain('ABM');
    await op('ABM_LOAD', 1_000).expect(422);
    // And can add a new one.
    await request(server)
      .post('/v1/platforms')
      .set('authorization', admin.auth)
      .send({ code: 'DJAMO', name: 'Djamo', color: '#111111' })
      .expect(201);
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
    expect(Object.keys(dash.body.byRegion)).toEqual(['Abidjan']);
    expect(Object.keys(dash.body.byCommune)).toHaveLength(5);
    // Treichville is seeded short of float, so it raises alerts.
    expect(
      dash.body.alerts.some((a: { code: string }) => a.code === 'ABJ-TRE-01'),
    ).toBe(true);

    const from = dash.body.points.find(
      (p: { kiosk: { code: string } }) => p.kiosk.code === 'ABJ-PLA-01',
    );
    const to = dash.body.points.find(
      (p: { kiosk: { code: string } }) => p.kiosk.code === 'ABJ-TRE-01',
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
      (p: { kiosk: { code: string } }) => p.kiosk.code === 'ABJ-TRE-01',
    );
    expect(to2.balances.FLOAT_WAVE).toBe(to.balances.FLOAT_WAVE + 50_000);
    expect(dash2.body.holdings.FLOAT_WAVE).toBe(holdingsBefore);
  });

  it('lets the admin open a point of sale and hire an agent', async () => {
    const admin = await login(DEMO_USERS.admin.phone);
    const k = await request(server)
      .post('/v1/kiosks')
      .set('authorization', admin.auth)
      .send({
        code: 'ABJ-ABO-01',
        name: 'Abobo Gare',
        region: 'Abidjan',
        commune: 'Abobo',
      })
      .expect(201);
    await request(server)
      .post('/v1/users')
      .set('authorization', admin.auth)
      .send({
        name: 'Ibrahim Soro',
        phone: '0700000106',
        pin: '1234',
        role: 'AGENT',
        kioskIds: [k.body.id],
      })
      .expect(400); // 4 digits: refused
    await request(server)
      .post('/v1/users')
      .set('authorization', admin.auth)
      .send({
        name: 'Ibrahim Soro',
        phone: '0700000106',
        pin: '851936',
        role: 'AGENT',
        kioskIds: [k.body.id],
      })
      .expect(201);
    const res = await request(server)
      .post('/v1/auth/login')
      .send({ phone: '0700000106', pin: '851936' })
      .expect(200);
    expect(res.body.user.mustChangePin).toBe(true);
    expect(res.body.user.kioskIds).toEqual([k.body.id]);
    expect(res.body.user.pinHash).toBeUndefined();
  });
});
