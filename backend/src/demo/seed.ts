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
import { sealKey } from '../abm/abm-signature.js';
import { AbmService } from '../abm/abm.service.js';
import { AbmStore } from '../abm/abm-store.js';
import { balanceOf } from '../domain/ledger.js';
import { machineAccount } from '../domain/types.js';

/** Everyone in the demo signs in with this PIN (6 digits, passes the PIN rules). */
export const DEMO_PIN = '582417';

/** The demo company also hosts ABMs (Automated Banking Machines). */
export const DEMO_ABM = {
  code: 'ABM',
  name: 'GAB / ABM',
  color: '#6A1B9A',
  kind: 'ABM' as const,
};
/** Points of sale that host an ABM in the demo (index in DEMO_POINTS). */
const ABM_POINTS = [0, 1, 3];

/**
 * Demo machines, one per ABM point. DEMO ONLY: their keys are derived from the
 * serial so tools/abm-sim can sign requests; real keys are random and shown once.
 */
export const DEMO_MACHINES = [
  { point: 0, serial: 'GAB-PLA-0001', model: 'NCR SelfServ 6622' },
  {
    point: 1,
    serial: 'GAB-ADJ-0001',
    model: 'Diebold Nixdorf DN 200',
    fault: 'Bourrage cassette 2',
  },
  { point: 3, serial: 'GAB-COC-0001', model: 'Hyosung MX8800' },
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
          Number(process.env.ABM_SIM_SECONDS ?? 20) * 1000,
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
    for (const [i, p] of DEMO_POINTS.entries()) {
      const k = await this.store.createKiosk({
        ...p,
        companyId: company.id,
        active: true,
      });
      kiosks.push(k);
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
      ) => {
        const op: OperationInput = {
          ...input,
          clientId: randomUUID(),
          recordedBy: by.id,
        };
        const postings = postingsFor(op);
        if (insufficientFunds(balances, postings)) return;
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
      };
      const at = (ms: number) => new Date(opening + ms).toISOString();
      const scale = i === 4 ? 0.35 : 1; // Treichville starts the day short of float
      await post(
        { type: 'CAPITAL_DEPOSIT', amount: funding.CASH, occurredAt: at(0) },
        admin,
      );
      const hasAbm = ABM_POINTS.includes(i);
      if (hasAbm) {
        // Head office funds the machine's first load, then the agent loads it.
        await post(
          { type: 'CAPITAL_DEPOSIT', amount: 2_000_000, occurredAt: at(0) },
          admin,
        );
        await post(
          {
            type: 'ABM_LOAD',
            operator: DEMO_ABM.code,
            amount: 2_000_000,
            occurredAt: at(60_000),
          },
          agents[i],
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
        const amount = Math.round((2_000 + rand() * 90_000) / 500) * 500;
        const big = amount >= this.config.kyc.idRequiredFromXof;
        await post(
          {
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
          },
          agents[i],
        );
      }
      if (hasAbm) {
        // Withdrawals paid out by the machine, read from its counter during the day.
        const heavy = i === 3 ? 1.9 : 1; // Cocody's ABM runs low by evening
        for (const [n, share] of [0.25, 0.3, 0.2].entries()) {
          await post(
            {
              type: 'ABM_DISPENSED',
              operator: DEMO_ABM.code,
              amount: Math.round((2_000_000 * share * heavy) / 5_000) * 5_000,
              occurredAt: at(((n + 1) / 4) * span),
            },
            agents[i],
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
