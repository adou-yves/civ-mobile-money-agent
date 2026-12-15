import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { BUSINESS_CONFIG } from '../config.js';
import type { BusinessConfig } from '../config.js';
import { hashPin } from '../auth/password.js';
import {
  applyPostings,
  insufficientFunds,
  postingsFor,
} from '../domain/ledger.js';
import { DEFAULT_PLATFORMS, OperationInput } from '../domain/types.js';
import { pinWeakness } from '../auth/password.js';
import { estimateCommission } from '../domain/commission.js';
import { LedgerStore } from '../store/ledger-store.js';
import type { Kiosk, User } from '../store/ledger-store.js';
import { AbmSimulator, fillCassettes } from '../abm/abm-simulator.js';
import { newOrderCode, orderCodeHash, sealKey } from '../abm/abm-signature.js';
import { AbmService } from '../abm/abm.service.js';
import { AbmStore } from '../abm/abm-store.js';
import { balanceOf } from '../domain/ledger.js';
import { machineAccount } from '../domain/types.js';
import { envNumber } from '../env.js';

/** Everyone in the demo signs in with this PIN (6 digits, passes the PIN rules). */
export const DEMO_PIN = '582417';

/** The demo company also hosts ABMs (Automated Banking Machines). */
export const DEMO_ABM = {
  code: 'ABM',
  name: 'GAB / ABM',
  color: '#6A1B9A',
  kind: 'ABM' as const,
};
/** Every point hosts an ABM: agents never handle cash, the machine does. */
const ABM_POINTS = [0, 1, 2, 3, 4];
/** What the cash-in-transit company loads into each machine in the morning. */
const REPLENISH = [3_000_000, 2_000_000, 2_500_000, 2_000_000, 1_500_000];

/**
 * Demo machines, one per ABM point. DEMO ONLY: their keys are derived from the
 * serial so tools/abm-sim can sign requests; real keys are random and shown once.
 */
export const DEMO_MACHINES = [
  { point: 0, serial: 'GAB-PLA-0001', model: 'NCR, recycleur dépôt-retrait' },
  {
    point: 1,
    serial: 'GAB-ADJ-0001',
    model: 'Diebold Nixdorf, recycleur dépôt-retrait',
    fault: 'Bourrage cassette 2',
  },
  {
    point: 3,
    serial: 'GAB-COC-0001',
    model: 'Hyosung, recycleur dépôt-retrait',
  },
  { point: 2, serial: 'GAB-YOP-0001', model: 'NCR, recycleur dépôt-retrait' },
  {
    point: 4,
    serial: 'GAB-TRE-0001',
    model: 'Hyosung, recycleur dépôt-retrait',
  },
];
export const demoMachineKey = (serial: string) => `demo-key-${serial}`;
const WALLETS = DEFAULT_PLATFORMS.map((p) => p.code);

export const DEMO_POINTS = [
  {
    code: 'ABJ-PLA-01',
    name: 'Plateau Cité Administrative',
    region: 'Abidjan',
    commune: 'Plateau',
  },
  {
    code: 'ABJ-ADJ-01',
    name: 'Adjamé Liberté',
    region: 'Abidjan',
    commune: 'Adjamé',
  },
  {
    code: 'ABJ-YOP-01',
    name: 'Yopougon Siporex',
    region: 'Abidjan',
    commune: 'Yopougon',
  },
  {
    code: 'ABJ-COC-01',
    name: 'Cocody Riviera 2',
    region: 'Abidjan',
    commune: 'Cocody',
  },
  {
    code: 'ABJ-TRE-01',
    name: 'Treichville Gare Sud',
    region: 'Abidjan',
    commune: 'Treichville',
  },
] as const;

export const DEMO_USERS = {
  admin: { name: 'Direction générale', phone: '0700000001' },
  agents: [
    '0700000101',
    '0700000102',
    '0700000103',
    '0700000104',
    '0700000105',
  ],
};
const AGENT_NAMES = [
  'Awa Koné',
  'Yao Kouassi',
  'Fatou Traoré',
  'Koffi N’Guessan',
  'Mariam Diabaté',
];

/** Illustrative only: NOT real operator commission grids. */
const DEMO_COMMISSIONS: BusinessConfig['commissions'] = Object.fromEntries([
  ...WALLETS.map((op) => [
    op,
    {
      CASH_IN: [{ upTo: null, rateBps: 30 }],
      CASH_OUT: [{ upTo: null, rateBps: 50 }],
    },
  ]),
  [DEMO_ABM.code, { ABM_DISPENSED: [{ upTo: null, rateBps: 20 }] }],
]);

/**
 * Starts the API with a fictional company of five points of sale and a day of
 * activity (DEMO_SEED=true), or creates the first admin of a real company
 * (BOOTSTRAP_COMPANY, BOOTSTRAP_ADMIN_PHONE, BOOTSTRAP_ADMIN_PIN) on an empty store.
 */
@Injectable()
export class DemoSeeder implements OnApplicationBootstrap {
  private readonly log = new Logger('Seed');

  constructor(
    private readonly store: LedgerStore,
    private readonly abmStore: AbmStore,
    private readonly abm: AbmService,
    private readonly simulator: AbmSimulator,
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  async onApplicationBootstrap() {
    if (process.env.DEMO_SEED === 'true') {
      const { company } = await this.seedDemo();
      if (process.env.ABM_SIMULATOR !== 'false')
        this.simulator.start(
          company.id,
          envNumber('ABM_SIM_SECONDS', 20, { min: 1, max: 3600 }) * 1000,
        );
      return;
    }
    const {
      BOOTSTRAP_COMPANY: name,
      BOOTSTRAP_ADMIN_PHONE: phone,
      BOOTSTRAP_ADMIN_PIN: pin,
    } = process.env;
    if (name && phone && pin && !(await this.store.findUserByPhone(phone))) {
      const weak = pinWeakness(pin, phone);
      if (weak) throw new Error(`BOOTSTRAP_ADMIN_PIN refused: ${weak}`);
      const company = await this.store.createCompany({ name });
      for (const p of DEFAULT_PLATFORMS) {
        await this.store.upsertPlatform({
          ...p,
          companyId: company.id,
          active: true,
        });
      }
      await this.store.createUser({
        companyId: company.id,
        name: 'Administrateur',
        phone,
        pinHash: hashPin(pin),
        role: 'ADMIN',
        kioskIds: [],
        active: true,
        // The bootstrap PIN sits in an environment variable: replace it at first sign-in.
        mustChangePin: true,
        failedAttempts: 0,
        lockedUntil: null,
      });
      this.log.log(`Created company ${name} and its first admin`);
    }
  }

  async seedDemo(now = new Date()) {
    if (!Object.keys(this.config.commissions).length)
      this.config.commissions = DEMO_COMMISSIONS;
    if (!Object.keys(this.config.lowFloat).length) {
      this.config.lowFloat = {
        CASH: 150_000,
        FLOAT_ORANGE: 150_000,
        FLOAT_MTN: 100_000,
        FLOAT_MOOV: 50_000,
        FLOAT_WAVE: 100_000,
        MACHINE_ABM: 500_000,
      };
    }
    const company = await this.store.createCompany({
      name: 'Kiosque Express CI (démo)',
    });
    for (const p of [...DEFAULT_PLATFORMS, DEMO_ABM]) {
      await this.store.upsertPlatform({
        ...p,
        companyId: company.id,
        active: true,
      });
    }
    const pinHash = hashPin(DEMO_PIN);
    const base = {
      companyId: company.id,
      pinHash,
      active: true,
      mustChangePin: false,
      failedAttempts: 0,
      lockedUntil: null,
    };
    const admin = await this.store.createUser({
      ...base,
      ...DEMO_USERS.admin,
      role: 'ADMIN',
      kioskIds: [],
    });
    const kiosks: Kiosk[] = [];
    const agents: User[] = [];
    // GAB-only edition: the sites are the machines; no agents, head office only.
    const gabOnly = this.config.edition === 'gab';
    const counterCash = this.config.cashPolicy !== 'none';
    for (const [i, p] of DEMO_POINTS.entries()) {
      const k = await this.store.createKiosk({
        ...p,
        ...(gabOnly
          ? { code: p.code.replace('ABJ-', 'GAB-'), name: `GAB ${p.name}` }
          : {}),
        companyId: company.id,
        active: true,
      });
      kiosks.push(k);
      if (!gabOnly)
        agents.push(
          await this.store.createUser({
            ...base,
            name: AGENT_NAMES[i],
            phone: DEMO_USERS.agents[i],
            role: 'AGENT',
            kioskIds: [k.id],
          }),
        );
    }

    // A deterministic day of activity so screenshots and tests are stable.
    let seed = 42;
    const rand = () =>
      (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31;
    const day = now.toISOString().slice(0, 10);
    const opening = new Date(`${day}T07:30:00Z`).getTime();
    const span = Math.max(now.getTime() - opening, 3_600_000);
    const funding: Record<string, number> = {
      CASH: 600_000,
      ORANGE: 500_000,
      MTN: 350_000,
      MOOV: 150_000,
      WAVE: 400_000,
    };
    const busy = [1, 1.6, 1.3, 0.8, 0.5];

    for (const [i, k] of kiosks.entries()) {
      let balances = await this.store.balances(k.id);
      const post = async (
        input: Omit<OperationInput, 'clientId' | 'recordedBy'>,
        by: User,
        clientId: string = randomUUID(),
      ) => {
        const op: OperationInput = {
          ...input,
          clientId,
          recordedBy: by.id,
        };
        const postings = postingsFor(op);
        if (insufficientFunds(balances, postings)) return false;
        balances = applyPostings(balances, postings);
        await this.store.recordOperation(
          {
            ...op,
            kioskId: k.id,
            kycRequired:
              this.config.kyc.appliesTo.includes(op.type) &&
              op.amount >= this.config.kyc.idRequiredFromXof,
            commissionEstimate: estimateCommission(
              this.config.commissions,
              op.operator,
              op.type,
              op.amount,
            ),
          },
          postings,
        );
        return true;
      };
      const at = (ms: number) => new Date(opening + ms).toISOString();
      // Customers deposit and withdraw notes at the machine; the agent never
      // holds cash. Adjamé's machine broke during the day: the agent sends
      // its customers to the nearest working GAB (or, where head office allows
      // counter cash as a fallback, serves them at the counter).
      const machineServes = DEMO_MACHINES.some(
        (m) => m.point === i && (!m.fault || !counterCash),
      );
      const staff = gabOnly ? admin : agents[i];
      const machineSerial = DEMO_MACHINES.find((m) => m.point === i)?.serial;
      /** A deposit or withdrawal the customer completed at the machine with a code. */
      const viaMachine = async (
        input: Omit<OperationInput, 'clientId' | 'recordedBy'>,
        status: 'DONE' | 'TO_SEND',
        channel: 'AGENT' | 'SELF' = 'AGENT',
      ) => {
        const kind = input.type === 'CASH_IN' ? 'DEPOSIT' : 'WITHDRAWAL';
        const id = randomUUID();
        const code = newOrderCode();
        // Self-service: the machine, not an agent, recorded it.
        const by =
          channel === 'SELF' || gabOnly
            ? ({ id: `device:${machineSerial}` } as User)
            : agents[i];
        const ok = await post(
          { ...input, viaMachine: DEMO_ABM.code },
          by,
          `order:${id}`,
        );
        if (!ok) return;
        const created = new Date(Date.parse(input.occurredAt) - 120_000);
        const sentRef =
          status === 'DONE' && kind === 'DEPOSIT'
            ? `${input.operator!.slice(0, 2)}P${Math.floor(rand() * 1e10)}`
            : undefined;
        await this.abmStore.addOrder({
          channel: gabOnly ? 'SELF' : channel,
          clientId: randomUUID(),
          companyId: company.id,
          kioskId: k.id,
          kind,
          operator: input.operator!,
          machinePlatform: DEMO_ABM.code,
          amount: input.amount,
          codeHash: orderCodeHash(k.id, code),
          sealedCode: sealKey(code),
          status,
          customer: input.customer,
          operatorRef: input.operatorRef,
          sentRef,
          // Deposits: the e-money went to the customer's wallet automatically.
          payout: sentRef
            ? { status: 'SUCCEEDED', reference: sentRef }
            : undefined,
          cashAmount: input.amount,
          createdBy: by.id,
          createdAt: created.toISOString(),
          updatedAt: input.occurredAt,
          expiresAt: new Date(created.getTime() + 15 * 60_000).toISOString(),
          codesIssued: 1,
        });
      };
      const scale = i === 4 ? 0.35 : 1; // Treichville starts the day short of float
      // No petty cash at a point unless head office allows counter cash.
      if (counterCash)
        await post(
          {
            type: 'CAPITAL_DEPOSIT',
            amount: machineServes ? 200_000 : funding.CASH,
            occurredAt: at(0),
          },
          admin,
        );
      const hasAbm = ABM_POINTS.includes(i);
      if (hasAbm) {
        // The cash-in-transit company loads the machine for head office.
        await post(
          {
            type: 'ABM_REPLENISH',
            operator: DEMO_ABM.code,
            amount: REPLENISH[i],
            occurredAt: at(0),
          },
          admin,
        );
      }
      for (const op of WALLETS) {
        await post(
          {
            type: 'CAPITAL_DEPOSIT',
            operator: op,
            amount: Math.round(funding[op] * scale),
            occurredAt: at(0),
          },
          admin,
        );
      }
      const count = Math.round(22 * busy[i]);
      for (let n = 0; n < count; n++) {
        const operator = WALLETS[Math.floor(rand() * 4)];
        const type = rand() < 0.55 ? 'CASH_OUT' : 'CASH_IN';
        // The machine takes notes (multiples of 1 000) and pays 5 000s and 10 000s.
        const step = !machineServes ? 500 : type === 'CASH_OUT' ? 5_000 : 1_000;
        const amount = Math.round((2_000 + rand() * 90_000) / step) * step;
        const big = amount >= this.config.kyc.idRequiredFromXof;
        // Self-service: below the ID threshold, or with the ID read at the machine.
        const self = gabOnly || (!big && n % 2 === 0);
        const input = {
          type,
          operator,
          amount,
          occurredAt: at(((n + 1) / (count + 1)) * span),
          customer: {
            phone: `07${String(Math.floor(rand() * 1e8)).padStart(8, '0')}`,
            ...(big
              ? {
                  idType: 'CNI' as const,
                  idNumber: `CI${Math.floor(rand() * 1e9)}`,
                }
              : {}),
          },
          ...(type === 'CASH_OUT'
            ? { operatorRef: `MP${Math.floor(rand() * 1e10)}` }
            : {}),
        } as const;
        // Smaller amounts: often done by the customer alone at the machine.
        if (machineServes)
          await viaMachine(input, 'DONE', self ? 'SELF' : 'AGENT');
        else await post(input, staff);
      }
      if (machineServes && i === 0) {
        // The machine has just taken a customer's notes but the automatic
        // transfer failed: the agent (head office in the GAB edition) sends it.
        await viaMachine(
          {
            type: 'CASH_IN',
            operator: 'ORANGE',
            amount: 35_000,
            occurredAt: new Date(now.getTime() - 60_000).toISOString(),
            customer: { phone: '0701020304' },
          },
          'TO_SEND',
        );
      }
      if (hasAbm) {
        // Withdrawals paid out by the machine, read from its counter during the day.
        for (const [n, share] of [0.25, 0.3, 0.2].entries()) {
          await post(
            {
              type: 'ABM_DISPENSED',
              operator: DEMO_ABM.code,
              amount: Math.round((REPLENISH[i] * 0.6 * share) / 5_000) * 5_000,
              occurredAt: at(((n + 1) / 4) * span),
            },
            staff,
          );
        }
        if (i === 3) {
          // Cocody's machine runs low by evening: card withdrawals leave about 300 000 F.
          const extra =
            Math.floor(
              (balanceOf(balances, machineAccount(DEMO_ABM.code)) - 300_000) /
                5_000,
            ) * 5_000;
          if (extra > 0)
            await post(
              {
                type: 'ABM_DISPENSED',
                operator: DEMO_ABM.code,
                amount: extra,
                occurredAt: at(0.9 * span),
              },
              staff,
            );
        }
      }
    }
    // Connect the machines: the first heartbeat reports what is in the cassettes
    // and sets the counter baseline (withdrawals already recorded are not re-posted).
    for (const m of DEMO_MACHINES) {
      const k = kiosks[m.point];
      const [from, to] = [`${day}T00:00:00.000Z`, now.toISOString()];
      const dispensed = (await this.store.listOperations(k.id, from, to))
        .filter((o) => o.type === 'ABM_DISPENSED')
        .reduce((sum, o) => sum + o.amount, 0);
      const cash = balanceOf(
        await this.store.balances(k.id),
        machineAccount(DEMO_ABM.code),
      );
      const device = await this.abmStore.create({
        companyId: company.id,
        kioskId: k.id,
        platformCode: DEMO_ABM.code,
        serial: m.serial,
        model: m.model,
        sealedKey: sealKey(demoMachineKey(m.serial)),
        enabled: true,
        createdAt: now.toISOString(),
        lastSeenAt: null,
        report: null,
        lastCounter: null,
      });
      await this.abm.heartbeat(
        device,
        {
          state: m.fault ? 'FAULT' : 'IN_SERVICE',
          cassettes: fillCassettes(cash),
          dispensedCounter: dispensed,
          faults: m.fault ? [m.fault] : [],
          doorOpen: false,
        },
        new Date(), // connected now, whatever day the activity was seeded for
      );
    }

    this.log.log(
      `Demo company seeded: ${kiosks.length} points of sale, PIN ${DEMO_PIN} for every user`,
    );
    return { company, kiosks, admin, agents };
  }
}
