import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import {
  DEMO_MACHINES,
  DEMO_PIN,
  DEMO_USERS,
  DemoSeeder,
  demoMachineKey,
} from './../src/demo/seed.js';
import { signRequest } from './../src/abm/abm-signature.js';
import { configureApp } from './../src/setup.js';
import {
  SimulatedWalletGateway,
  WalletGateway,
} from './../src/wallets/wallet-gateway.js';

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
    app = moduleFixture.createNestApplication({ rawBody: true });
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

  it('connects the ABMs: signed heartbeats, automatic withdrawals, status and commands', async () => {
    const admin = await login(DEMO_USERS.admin.phone);
    const agent = await login(DEMO_USERS.agents[0]);
    const plateau = DEMO_MACHINES[0].serial;
    const send = (
      path: string,
      body: object,
      serial = plateau,
      key = demoMachineKey(serial),
      at = new Date().toISOString(),
    ) => {
      const raw = JSON.stringify(body);
      return request(server)
        .post(`/v1/abm/gateway/${path}`)
        .set('content-type', 'application/json')
        .set('x-abm-serial', serial)
        .set('x-abm-timestamp', at)
        .set('x-abm-signature', signRequest(key, at, raw))
        .send(raw);
    };

    const list = await request(server)
      .get('/v1/abm/devices')
      .set('authorization', admin.auth)
      .expect(200);
    expect(list.body).toHaveLength(5);
    const health = Object.fromEntries(
      list.body.map((d: { serial: string; health: string }) => [
        d.serial,
        d.health,
      ]),
    );
    expect(health).toEqual({
      'GAB-PLA-0001': 'OK',
      'GAB-ADJ-0001': 'FAULT',
      'GAB-COC-0001': 'LOW_CASH',
      'GAB-YOP-0001': 'OK',
      'GAB-TRE-0001': 'OK',
    });
    const pla = list.body.find((d: { serial: string }) => d.serial === plateau);
    expect(pla.cashGap).toBe(0);
    // An agent sees their own machine only, and cannot command it.
    const mine = await request(server)
      .get('/v1/abm/devices')
      .set('authorization', agent.auth)
      .expect(200);
    expect(mine.body.map((d: { serial: string }) => d.serial)).toEqual([
      plateau,
    ]);
    await request(server)
      .post(`/v1/abm/devices/${pla.id}/commands`)
      .set('authorization', agent.auth)
      .send({ type: 'OUT_OF_SERVICE' })
      .expect(403);

    // The machine pays out 150 000 F: the ledger follows by itself.
    const report = {
      state: 'IN_SERVICE',
      cassettes: [
        {
          position: 1,
          denomination: 10_000,
          count: pla.cassettes[0].count - 10,
        },
        {
          position: 2,
          denomination: 5_000,
          count: pla.cassettes[1].count - 10,
        },
        ...pla.cassettes.slice(2),
      ],
      dispensedCounter: 0,
      faults: [],
      doorOpen: false,
    };
    const before = (
      await request(server)
        .get(`/v1/abm/devices/${pla.id}`)
        .set('authorization', admin.auth)
    ).body;
    report.dispensedCounter = before.dispensedCounter + 150_000;
    await send('heartbeat', report).expect(200);
    const after = (
      await request(server)
        .get(`/v1/abm/devices/${pla.id}`)
        .set('authorization', admin.auth)
        .expect(200)
    ).body;
    expect(after.dispensedToday).toBe(before.dispensedToday + 150_000);
    expect(after.cashLedger).toBe(pla.cashLedger - 150_000);
    expect(after.cashGap).toBe(0);
    expect(after.owedByBank).toBe(pla.owedByBank + 150_000);
    expect(
      after.events.some((e: { kind: string }) => e.kind === 'DISPENSED'),
    ).toBe(true);

    // Wrong key, old timestamp, replayed request, unknown machine: all refused.
    await send('heartbeat', report, plateau, 'not-the-key').expect(401);
    await send(
      'heartbeat',
      report,
      plateau,
      undefined,
      new Date(Date.now() - 10 * 60_000).toISOString(),
    ).expect(401);
    const at = new Date().toISOString();
    await send('heartbeat', report, plateau, undefined, at).expect(200);
    await send('heartbeat', report, plateau, undefined, at).expect(401);
    await send('heartbeat', report, 'GAB-XXX-9999').expect(401);
    await send('heartbeat', { state: 'SLEEPING' }).expect(400);

    // Head office takes the machine out of service; the machine picks it up and answers.
    const cmd = await request(server)
      .post(`/v1/abm/devices/${pla.id}/commands`)
      .set('authorization', admin.auth)
      .send({ type: 'OUT_OF_SERVICE' })
      .expect(201);
    const hb = await send('heartbeat', report).expect(200);
    expect(hb.body.commands).toEqual([
      { id: cmd.body.id, type: 'OUT_OF_SERVICE' },
    ]);
    await send(`commands/${cmd.body.id}/ack`, { ok: true }).expect(200);
    await send('heartbeat', { ...report, state: 'OUT_OF_SERVICE' }).expect(200);
    const off = (
      await request(server)
        .get(`/v1/abm/devices/${pla.id}`)
        .set('authorization', admin.auth)
    ).body;
    expect(off.health).toBe('OUT_OF_SERVICE');
    expect(off.commands[0].status).toBe('DONE');

    // A new machine: its key is shown once and works; a disabled machine is refused.
    const points = await request(server)
      .get('/v1/kiosks')
      .set('authorization', admin.auth);
    const yop = points.body.find(
      (k: { code: string }) => k.code === 'ABJ-YOP-01',
    );
    const reg = await request(server)
      .post('/v1/abm/devices')
      .set('authorization', admin.auth)
      .send({
        kioskId: yop.id,
        platformCode: 'ABM',
        serial: 'GAB-YOP-0002',
        model: 'NCR SelfServ 6622',
      })
      .expect(201);
    // A serial already registered is refused.
    await request(server)
      .post('/v1/abm/devices')
      .set('authorization', admin.auth)
      .send({
        kioskId: yop.id,
        platformCode: 'ABM',
        serial: 'GAB-YOP-0001',
        model: 'X',
      })
      .expect(409);
    expect(reg.body.device.health).toBe('NOT_CONNECTED');
    await request(server)
      .post('/v1/abm/devices')
      .set('authorization', admin.auth)
      .send({
        kioskId: yop.id,
        platformCode: 'ORANGE',
        serial: 'GAB-YOP-0003',
        model: 'X',
      })
      .expect(422);
    const first = { ...report, cassettes: [], dispensedCounter: 0 };
    await send('heartbeat', first, 'GAB-YOP-0002', reg.body.key).expect(200);
    await request(server)
      .patch(`/v1/abm/devices/${reg.body.device.id}`)
      .set('authorization', admin.auth)
      .send({ enabled: false })
      .expect(200);
    await send('heartbeat', first, 'GAB-YOP-0002', reg.body.key).expect(401);
    const journal = await request(server)
      .get(`/v1/audit?day=${new Date().toISOString().slice(0, 10)}`)
      .set('authorization', admin.auth)
      .expect(200);
    const actions = journal.body.map((e: { action: string }) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'ABM_REGISTERED',
        'ABM_DISABLED',
        'ABM_COMMAND_OUT_OF_SERVICE',
      ]),
    );
  });

  it('serves deposits and withdrawals through the ABM so the agent never handles cash', async () => {
    const agent = await login(DEMO_USERS.agents[0]); // Plateau: machine in service
    const kioskId = agent.body.user.kioskIds[0] as string;
    const plateau = DEMO_MACHINES[0].serial;
    const gw = (path: string, body: object, serial = plateau) => {
      const raw = JSON.stringify(body);
      const at = new Date().toISOString();
      return request(server)
        .post(`/v1/abm/gateway/${path}`)
        .set('content-type', 'application/json')
        .set('x-abm-serial', serial)
        .set('x-abm-timestamp', at)
        .set('x-abm-signature', signRequest(demoMachineKey(serial), at, raw))
        .send(raw);
    };
    const api = (method: 'get' | 'post', path: string) =>
      request(server)
        [method](`/v1/kiosks/${kioskId}${path}`)
        .set('authorization', agent.auth);
    const summary = async () => (await api('get', '/summary').expect(200)).body;

    const s0 = await summary();
    expect(s0.machine).toMatchObject({ serving: true, platform: 'ABM' });

    // Counter cash is refused while the machine can serve the customer.
    const counter = await api('post', '/operations')
      .send({
        clientId: randomUUID(),
        type: 'CASH_IN',
        operator: 'ORANGE',
        amount: 20_000,
        occurredAt: new Date().toISOString(),
        customer: { phone: '0707070707' },
      })
      .expect(422);
    expect(counter.body.code).toBe('NO_CASH');

    // Deposit: code → the machine counts the notes → the agent sends the e-money.
    const depositBody = {
      clientId: randomUUID(),
      kind: 'DEPOSIT',
      operator: 'ORANGE',
      amount: 50_000,
      customer: { phone: '0707070707' },
    };
    const dep = await api('post', '/machine-orders')
      .send(depositBody)
      .expect(201);
    expect(dep.body.code).toMatch(/^\d{6}$/);
    // Notes only: no coins in the machine.
    await api('post', '/machine-orders')
      .send({ ...depositBody, clientId: randomUUID(), amount: 50_500 })
      .expect(422);
    expect(dep.body.status).toBe('WAITING');

    await gw('orders/redeem', {
      code: '000000' === dep.body.code ? '111111' : '000000',
    }).expect(404);
    // Another point's machine cannot use this point's code.
    await gw(
      'orders/redeem',
      { code: dep.body.code },
      DEMO_MACHINES[2].serial,
    ).expect(404);
    const job = await gw('orders/redeem', { code: dep.body.code }).expect(200);
    expect(job.body).toMatchObject({
      kind: 'DEPOSIT',
      amount: 50_000,
      wallet: 'Orange Money',
    });
    // Single use.
    await gw('orders/redeem', { code: dep.body.code }).expect(404);
    await gw(`orders/${job.body.id}/complete`, {
      ok: true,
      amount: 60_000,
    }).expect(422);
    await gw(`orders/${job.body.id}/complete`, {
      ok: true,
      amount: 45_000,
    }).expect(200);

    // The e-money went to the customer's wallet automatically.
    const sentAuto = (
      await api('get', `/machine-orders/${dep.body.id}`).expect(200)
    ).body;
    expect(sentAuto).toMatchObject({
      status: 'DONE',
      cashAmount: 45_000,
      code: null,
      autoSent: true,
      needsAction: false,
    });
    expect(sentAuto.sentRef).toMatch(/^OR/);

    // If the automatic transfer fails, the agent sends it and confirms.
    const dep2 = await api('post', '/machine-orders')
      .send({
        ...depositBody,
        clientId: randomUUID(),
        amount: 5_000,
        customer: { phone: '0707070799' },
      })
      .expect(201);
    const job2 = await gw('orders/redeem', { code: dep2.body.code }).expect(
      200,
    );
    await gw(`orders/${job2.body.id}/complete`, { ok: true }).expect(200);
    const toSend = (
      await api('get', `/machine-orders/${dep2.body.id}`).expect(200)
    ).body;
    expect(toSend).toMatchObject({
      status: 'TO_SEND',
      autoSent: false,
      needsAction: true,
    });
    expect(toSend.message).toMatch(/automatic transfer failed/);
    await api('post', `/machine-orders/${dep2.body.id}/sent`)
      .send({ sentRef: 'CI0001' })
      .expect(200);
    const s1 = await summary();
    expect(s1.balances.MACHINE_ABM).toBe(s0.balances.MACHINE_ABM + 50_000);
    expect(s1.balances.FLOAT_ORANGE).toBe(s0.balances.FLOAT_ORANGE - 50_000);
    expect(s1.balances.CASH).toBe(s0.balances.CASH);

    // Withdrawal: the customer has sent the e-money; the machine pays the notes.
    const wd = {
      clientId: randomUUID(),
      kind: 'WITHDRAWAL',
      operator: 'MTN',
      amount: 30_000,
      customer: { phone: '0505050505' },
    };
    const noRef = await api('post', '/machine-orders').send(wd).expect(422);
    expect(noRef.body.missing).toEqual(['operatorRef']);
    await api('post', '/machine-orders')
      .send({ ...wd, amount: 32_500, operatorRef: 'MP777' })
      .expect(422);
    const w = await api('post', '/machine-orders')
      .send({ ...wd, operatorRef: 'MP777' })
      .expect(201);
    await api('post', '/machine-orders')
      .send({ ...wd, clientId: randomUUID(), operatorRef: 'MP777' })
      .expect(409);
    const wjob = await gw('orders/redeem', { code: w.body.code }).expect(200);
    // The machine's counter includes this payout: the next heartbeat must not post it again.
    const before = (
      await request(server)
        .get('/v1/abm/devices')
        .set('authorization', agent.auth)
    ).body.find((d: { serial: string }) => d.serial === plateau);
    await gw(`orders/${wjob.body.id}/complete`, { ok: true }).expect(200);
    await gw('heartbeat', {
      state: 'IN_SERVICE',
      cassettes: before.cassettes,
      dispensedCounter: before.dispensedCounter + 30_000,
      faults: [],
      doorOpen: false,
    }).expect(200);
    const s2 = await summary();
    expect(s2.balances.MACHINE_ABM).toBe(s1.balances.MACHINE_ABM - 30_000);
    expect(s2.balances.FLOAT_MTN).toBe(s1.balances.FLOAT_MTN + 30_000);
    expect(s2.balances.FLOAT_ABM).toBe(s1.balances.FLOAT_ABM);

    // A failed payout keeps the withdrawal open until a new code or a refund.
    const w2 = await api('post', '/machine-orders')
      .send({
        ...wd,
        clientId: randomUUID(),
        amount: 10_000,
        operatorRef: 'MP778',
      })
      .expect(201);
    const j2 = await gw('orders/redeem', { code: w2.body.code }).expect(200);
    await gw(`orders/${j2.body.id}/complete`, {
      ok: false,
      message: 'Bourrage',
    }).expect(200);
    const list = (await api('get', '/machine-orders').expect(200)).body;
    const failed = list.find((o: { id: string }) => o.id === w2.body.id);
    expect(failed).toMatchObject({ status: 'FAILED', needsAction: true });
    const again = await api(
      'post',
      `/machine-orders/${w2.body.id}/reissue`,
    ).expect(200);
    expect(again.body.code).toMatch(/^\d{6}$/);
    expect(again.body.codesIssued).toBe(2);
    await api('post', `/machine-orders/${w2.body.id}/cancel`).expect(200);

    // Operations served by the machine are in the day's list, with the agent accountable.
    const ops = (
      await api('get', '/operations')
        .query({ day: new Date().toISOString().slice(0, 10) })
        .expect(200)
    ).body;
    expect(
      ops.filter((o: { viaMachine?: string }) => o.viaMachine === 'ABM').length,
    ).toBeGreaterThanOrEqual(2);

    // Guessing codes locks the machine's code entry.
    for (let n = 0; n < 5; n++)
      await gw('orders/redeem', { code: String(100000 + n) });
    await gw('orders/redeem', { code: '123456' }).expect(429);

    // A point whose machine is broken falls back to counter cash; no codes there.
    const adj = await login(DEMO_USERS.agents[1]);
    const adjKiosk = adj.body.user.kioskIds[0] as string;
    const r = await request(server)
      .post(`/v1/kiosks/${adjKiosk}/machine-orders`)
      .set('authorization', adj.auth)
      .send({ ...wd, clientId: randomUUID(), operatorRef: 'MP900' })
      .expect(422);
    expect(r.body.reason).toBe('FAULT');
  });

  it('takes e-money by QR, SMS code or phone approval, and lets customers serve themselves', async () => {
    const wallets = app.get(WalletGateway) as SimulatedWalletGateway;
    Object.assign(wallets, { approveMs: 0 }); // the demo customer approves at once
    const agent = await login(DEMO_USERS.agents[0]); // Plateau
    const kioskId = agent.body.user.kioskIds[0] as string;
    const plateau = DEMO_MACHINES[0].serial;
    const gw = (path: string, body: object) => {
      const raw = JSON.stringify(body);
      const at = new Date().toISOString();
      return request(server)
        .post(`/v1/abm/gateway/${path}`)
        .set('content-type', 'application/json')
        .set('x-abm-serial', plateau)
        .set('x-abm-timestamp', at)
        .set('x-abm-signature', signRequest(demoMachineKey(plateau), at, raw))
        .send(raw);
    };
    const api = (method: 'get' | 'post', path: string) =>
      request(server)
        [method](`/v1/kiosks/${kioskId}${path}`)
        .set('authorization', agent.auth);
    const summary = async () => (await api('get', '/summary').expect(200)).body;

    const opts = (await api('get', '/machine-orders/options').expect(200)).body;
    expect(opts.methods.WAVE.pay).toEqual(['QR']);
    expect(opts.methods.ORANGE.pay).toContain('OTP');
    expect(opts.selfMax).toBe(99_999);

    const wd = {
      kind: 'WITHDRAWAL',
      amount: 20_000,
      customer: { phone: '0505050505' },
    };
    // A method the operator does not offer is refused.
    await api('post', '/machine-orders')
      .send({
        ...wd,
        clientId: randomUUID(),
        operator: 'WAVE',
        payMethod: 'OTP',
      })
      .expect(422);

    // QR (Wave): the customer scans the QR on the agent's screen and approves.
    const qr = await api('post', '/machine-orders')
      .send({
        ...wd,
        clientId: randomUUID(),
        operator: 'WAVE',
        payMethod: 'QR',
      })
      .expect(201);
    expect(qr.body).toMatchObject({ status: 'AWAITING_PAYMENT', code: null });
    expect(qr.body.payment.qrPayload).toMatch(/^https:\/\//);
    const paid = (await api('get', `/machine-orders/${qr.body.id}`).expect(200))
      .body;
    expect(paid.status).toBe('WAITING');
    expect(paid.code).toMatch(/^\d{6}$/);
    expect(paid.operatorRef).toMatch(/^WA/);

    // SMS code (Orange): wrong code, then the right one.
    const otp = await api('post', '/machine-orders')
      .send({
        ...wd,
        clientId: randomUUID(),
        operator: 'ORANGE',
        payMethod: 'OTP',
      })
      .expect(201);
    expect(otp.body.payment.demoOtp).toMatch(/^\d{6}$/);
    const wrong = otp.body.payment.demoOtp === '000000' ? '111111' : '000000';
    const bad = await api('post', `/machine-orders/${otp.body.id}/otp`)
      .send({ otp: wrong })
      .expect(422);
    expect(bad.body.code).toBe('WRONG_OTP');
    const ok = await api('post', `/machine-orders/${otp.body.id}/otp`)
      .send({ otp: otp.body.payment.demoOtp })
      .expect(200);
    expect(ok.body.status).toBe('WAITING');
    expect(ok.body.code).toMatch(/^\d{6}$/);
    // Three wrong codes: the operator refuses the payment.
    const otp2 = await api('post', '/machine-orders')
      .send({
        ...wd,
        clientId: randomUUID(),
        operator: 'ORANGE',
        payMethod: 'OTP',
      })
      .expect(201);
    const wrong2 = otp2.body.payment.demoOtp === '000000' ? '111111' : '000000';
    for (let n = 0; n < 2; n++)
      await api('post', `/machine-orders/${otp2.body.id}/otp`)
        .send({ otp: wrong2 })
        .expect(422);
    const refused = await api('post', `/machine-orders/${otp2.body.id}/otp`)
      .send({ otp: wrong2 })
      .expect(200);
    expect(refused.body).toMatchObject({
      status: 'FAILED',
      needsAction: false,
    });

    // Self-service deposit: the customer shows their wallet QR, inserts notes.
    const s0 = await summary();
    await gw('self/start', {
      kind: 'DEPOSIT',
      operator: 'MTN',
      qr: 'nothing',
    }).expect(400);
    const sd = await gw('self/start', {
      kind: 'DEPOSIT',
      operator: 'MTN',
      qr: 'momo://pay?to=%2B2250102030405',
    }).expect(200);
    expect(sd.body).toMatchObject({ status: 'AT_MACHINE', amount: 99_000 });
    await gw(`orders/${sd.body.id}/complete`, {
      ok: true,
      amount: 15_000,
    }).expect(200);
    const s1 = await summary();
    expect(s1.balances.MACHINE_ABM).toBe(s0.balances.MACHINE_ABM + 15_000);
    expect(s1.balances.FLOAT_MTN).toBe(s0.balances.FLOAT_MTN - 15_000);
    const list = (await api('get', '/machine-orders').expect(200)).body;
    const self = list.find((o: { id: string }) => o.id === sd.body.id);
    expect(self).toMatchObject({
      channel: 'SELF',
      status: 'DONE',
      autoSent: true,
      customerPhone: '0102030405',
    });
    expect(self.createdBy).toBe(`device:${plateau}`);

    // Self-service withdrawal above the limit: the agent must step in.
    const big = await gw('self/start', {
      kind: 'WITHDRAWAL',
      operator: 'MTN',
      msisdn: '0102030405',
      amount: 150_000,
    }).expect(422);
    expect(big.body.code).toBe('SEE_AGENT');
    // Below it: approval on the phone, then the machine pays the notes.
    const sw = await gw('self/start', {
      kind: 'WITHDRAWAL',
      operator: 'MTN',
      msisdn: '0102030405',
      amount: 25_000,
    }).expect(200);
    expect(sw.body).toMatchObject({
      status: 'AWAITING_PAYMENT',
      payment: { method: 'PROMPT' },
    });
    // Not paid yet in the books: the machine cannot pay out before the status says so.
    const st = await gw(`self/${sw.body.id}/status`, {}).expect(200);
    expect(st.body.status).toBe('AT_MACHINE');
    await gw(`orders/${sw.body.id}/complete`, { ok: true }).expect(200);
    const s2 = await summary();
    expect(s2.balances.MACHINE_ABM).toBe(s1.balances.MACHINE_ABM - 25_000);
    expect(s2.balances.FLOAT_MTN).toBe(s1.balances.FLOAT_MTN + 25_000);
    expect(s2.balances.CASH).toBe(s0.balances.CASH);

    // An unpaid self-service withdrawal cannot be completed by the machine.
    Object.assign(wallets, { approveMs: 60_000 });
    const sw2 = await gw('self/start', {
      kind: 'WITHDRAWAL',
      operator: 'MTN',
      msisdn: '0102030405',
      amount: 10_000,
    }).expect(200);
    await gw(`orders/${sw2.body.id}/complete`, { ok: true }).expect(404);
    await gw(`self/${sw2.body.id}/cancel`, {}).expect(200);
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

  describe('when head office allows counter cash as a fallback (COUNTER_CASH=fallback)', () => {
    beforeAll(() => {
      process.env.COUNTER_CASH = 'fallback';
    });
    afterAll(() => {
      delete process.env.COUNTER_CASH;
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

      // The machine is connected: its withdrawals arrive by themselves, nobody types them.
      await op('ABM_DISPENSED', 200_000).expect(422);
      await op('ABM_LOAD', 100_000).expect(201);
      await op('ABM_UNLOAD', 50_000).expect(201);
      // ABM operations do not apply to a wallet, and wallet operations do not apply to an ABM.
      await op('ABM_LOAD', 1_000, 'ORANGE').expect(422);
      await op('CASH_IN', 1_000, 'ABM').expect(422);
      // Nobody can take out more than the machine holds.
      await op('ABM_UNLOAD', 90_000_000).expect(422);

      const after = await sum();
      expect(after.MACHINE_ABM).toBe(before.MACHINE_ABM + 100_000 - 50_000);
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
      const agent = await login(DEMO_USERS.agents[1]); // Adjamé: its GAB is broken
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
      expect(ops.body[0].recordedByName).toBe('Yao Kouassi');
    });
  });

  it('keeps agents away from cash: no counter cash, no machine loading, nearest working GABs', async () => {
    const config = await request(server).get('/v1/config').expect(200);
    expect(config.body).toMatchObject({
      edition: 'agents',
      cashPolicy: 'none',
      selfMax: 99_999,
      selfIdAtMachine: false,
    });
    const op = (
      auth: string,
      kioskId: string,
      type: string,
      operator: string,
    ) =>
      request(server)
        .post(`/v1/kiosks/${kioskId}/operations`)
        .set('authorization', auth)
        .send({
          clientId: randomUUID(),
          type,
          amount: 20_000,
          operator,
          occurredAt: `${DAY}T13:00:00Z`,
          customer: { phone: '0707070707' },
        });
    // Adjamé: its GAB is broken. Even then the agent takes no notes, and the
    // app lists the working GABs, nearest first.
    const adj = await login(DEMO_USERS.agents[1]);
    const adjId = adj.body.user.kioskIds[0] as string;
    const refused = await op(adj.auth, adjId, 'CASH_OUT', 'MTN').expect(422);
    expect(refused.body).toMatchObject({ code: 'NO_CASH', machineHere: false });
    const communes = refused.body.alternatives.map(
      (a: { commune: string }) => a.commune,
    );
    expect(communes[0]).toBe('Plateau');
    expect(communes).not.toContain('Adjamé');
    expect(refused.body.alternatives[0].km).toBeGreaterThan(0);
    const sum = await request(server)
      .get(`/v1/kiosks/${adjId}/summary`)
      .set('authorization', adj.auth)
      .expect(200);
    expect(sum.body.machine.cashPolicy).toBe('none');
    expect(sum.body.machine.alternatives.length).toBe(communes.length);
    // No cash drawer at any point.
    expect(sum.body.balances.CASH ?? 0).toBe(0);
    // Offline records are refused too: there is no cash to record.
    const sync = await request(server)
      .post(`/v1/kiosks/${adjId}/sync`)
      .set('authorization', adj.auth)
      .send({
        operations: [
          {
            clientId: randomUUID(),
            type: 'CASH_IN',
            amount: 5_000,
            operator: 'WAVE',
            occurredAt: `${DAY}T13:00:00Z`,
            customer: { phone: '0707070707' },
          },
        ],
      });
    expect(sync.body.results[0].status).toBe('rejected');

    // Plateau: the GAB works, the agent gives the customer a code instead.
    const pla = await login(DEMO_USERS.agents[0]);
    const plaId = pla.body.user.kioskIds[0] as string;
    const here = await op(pla.auth, plaId, 'CASH_IN', 'ORANGE').expect(422);
    expect(here.body).toMatchObject({ code: 'NO_CASH', machineHere: true });
    // Agents neither load nor empty the machine: head office's carrier does.
    const load = await op(pla.auth, plaId, 'ABM_LOAD', 'ABM').expect(422);
    expect(load.body.code).toBe('NO_CASH');
  });

  describe('GAB-only edition (EDITION=gab): head office and machines, no agents', () => {
    beforeAll(() => {
      process.env.EDITION = 'gab';
    });
    afterAll(() => {
      delete process.env.EDITION;
    });

    it('serves customers alone at the GAB, with the ID read by the machine above the threshold', async () => {
      const config = await request(server).get('/v1/config').expect(200);
      expect(config.body).toMatchObject({
        edition: 'gab',
        cashPolicy: 'none',
        selfMax: 1_000_000,
        selfMaxNoId: 99_999,
        selfIdAtMachine: true,
        kycIdFrom: 100_000,
      });
      // No agents in this edition: head office only.
      await request(server)
        .post('/v1/auth/login')
        .send({ phone: DEMO_USERS.agents[0], pin: DEMO_PIN })
        .expect(401);
      const admin = await login(DEMO_USERS.admin.phone);
      const sites = await request(server)
        .get('/v1/kiosks')
        .set('authorization', admin.auth)
        .expect(200);
      expect(sites.body).toHaveLength(5);
      const site = sites.body.find(
        (k: { code: string }) => k.code === 'GAB-PLA-01',
      );
      expect(site.name).toBe('GAB Plateau Cité Administrative');
      // Head office cannot create an agent account in this edition.
      const noAgent = await request(server)
        .post('/v1/users')
        .set('authorization', admin.auth)
        .send({
          name: 'Agent Test',
          phone: '0700000999',
          pin: '730518',
          role: 'AGENT',
          kioskIds: [site.id],
        })
        .expect(422);
      expect(noAgent.body.code).toBe('NO_AGENTS');
      // Agent codes do not exist here.
      await request(server)
        .post(`/v1/kiosks/${site.id}/machine-orders`)
        .set('authorization', admin.auth)
        .send({
          clientId: randomUUID(),
          kind: 'DEPOSIT',
          operator: 'ORANGE',
          amount: 20_000,
          customer: { phone: '0707070707' },
        })
        .expect(422);
      // The day so far: every customer served alone at a machine.
      const ops = await request(server)
        .get(`/v1/kiosks/${site.id}/operations`)
        .query({ day: DAY })
        .set('authorization', admin.auth)
        .expect(200);
      const customerOps = ops.body.filter((o: { type: string }) =>
        ['CASH_IN', 'CASH_OUT'].includes(o.type),
      );
      expect(customerOps.length).toBeGreaterThan(5);
      expect(
        customerOps.every(
          (o: { recordedByName: string }) =>
            o.recordedByName === 'client en libre-service',
        ),
      ).toBe(true);

      const wallets = app.get(WalletGateway) as SimulatedWalletGateway;
      Object.assign(wallets, { approveMs: 0 });
      const gw = (path: string, body: object) => {
        const raw = JSON.stringify(body);
        const at = new Date().toISOString();
        const serial = DEMO_MACHINES[0].serial;
        return request(server)
          .post(`/v1/abm/gateway/${path}`)
          .set('content-type', 'application/json')
          .set('x-abm-serial', serial)
          .set('x-abm-timestamp', at)
          .set('x-abm-signature', signRequest(demoMachineKey(serial), at, raw))
          .send(raw);
      };
      const id = { idType: 'CNI', idNumber: 'CI004512378' };
      // 300 000 F: the machine asks for the ID card first.
      const noId = await gw('self/start', {
        kind: 'WITHDRAWAL',
        operator: 'ORANGE',
        msisdn: '0102030405',
        amount: 300_000,
      }).expect(422);
      expect(noId.body.code).toBe('ID_REQUIRED');
      const tooBig = await gw('self/start', {
        kind: 'WITHDRAWAL',
        operator: 'ORANGE',
        msisdn: '0102030405',
        amount: 1_500_000,
        customer: id,
      }).expect(422);
      expect(tooBig.body).toMatchObject({
        code: 'ABOVE_LIMIT',
        limit: 1_000_000,
      });
      const wd = await gw('self/start', {
        kind: 'WITHDRAWAL',
        operator: 'ORANGE',
        msisdn: '0102030405',
        amount: 300_000,
        customer: id,
        payMethod: 'QR',
      }).expect(200);
      expect((await gw(`self/${wd.body.id}/status`, {})).body.status).toBe(
        'AT_MACHINE',
      );
      await gw(`orders/${wd.body.id}/complete`, { ok: true }).expect(200);
      const after = await request(server)
        .get(`/v1/kiosks/${site.id}/operations`)
        .query({ day: new Date().toISOString().slice(0, 10) })
        .set('authorization', admin.auth);
      const done = after.body.find(
        (o: { amount: number; type: string }) =>
          o.type === 'CASH_OUT' && o.amount === 300_000,
      );
      expect(done).toMatchObject({ kycRequired: true, viaMachine: 'ABM' });

      // Deposit: without ID up to 99 000 F of notes; with the ID, more.
      const small = await gw('self/start', {
        kind: 'DEPOSIT',
        operator: 'WAVE',
        msisdn: '0102030405',
      }).expect(200);
      expect(small.body).toMatchObject({
        amount: 99_000,
        idRaisesLimitTo: 1_000_000,
      });
      await gw(`self/${small.body.id}/cancel`, {}).expect(200);
      const large = await gw('self/start', {
        kind: 'DEPOSIT',
        operator: 'WAVE',
        msisdn: '0102030405',
        customer: id,
      }).expect(200);
      expect(large.body.amount).toBeGreaterThan(99_000);
      expect(large.body.idRaisesLimitTo).toBeNull();
    });
  });
});
