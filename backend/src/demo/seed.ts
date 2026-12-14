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
import { OPERATORS, OperationInput, Operator } from '../domain/types.js';
import { estimateCommission } from '../domain/commission.js';
import { LedgerStore } from '../store/ledger-store.js';
import type { Kiosk, User } from '../store/ledger-store.js';

/** Everyone in the demo signs in with this PIN. */
export const DEMO_PIN = '1234';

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
    code: 'BKE-COM-01',
    name: 'Bouaké Commerce',
    region: 'Gbêkê',
    commune: 'Bouaké',
  },
  {
    code: 'SPE-POR-01',
    name: 'San-Pédro Port',
    region: 'San-Pédro',
    commune: 'San-Pédro',
  },
] as const;

export const DEMO_USERS = {
  admin: { name: 'Direction générale', phone: '0700000001' },
  supervisor: { name: 'Superviseur Abidjan', phone: '0700000002' },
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
const DEMO_COMMISSIONS: BusinessConfig['commissions'] = Object.fromEntries(
  OPERATORS.map((op) => [
    op,
    {
      CASH_IN: [{ upTo: null, rateBps: 30 }],
      CASH_OUT: [{ upTo: null, rateBps: 50 }],
    },
  ]),
);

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
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  async onApplicationBootstrap() {
    if (process.env.DEMO_SEED === 'true') {
      await this.seedDemo();
      return;
    }
    const {
      BOOTSTRAP_COMPANY: name,
      BOOTSTRAP_ADMIN_PHONE: phone,
      BOOTSTRAP_ADMIN_PIN: pin,
    } = process.env;
    if (name && phone && pin && !(await this.store.findUserByPhone(phone))) {
      const company = await this.store.createCompany({ name });
      await this.store.createUser({
        companyId: company.id,
        name: 'Administrateur',
        phone,
        pinHash: hashPin(pin),
        role: 'ADMIN',
        regions: [],
        kioskIds: [],
        active: true,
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
      };
    }
    const company = await this.store.createCompany({
      name: 'Kiosque Express CI (démo)',
    });
    const pinHash = hashPin(DEMO_PIN);
    const base = { companyId: company.id, pinHash, active: true };
    const admin = await this.store.createUser({
      ...base,
      ...DEMO_USERS.admin,
      role: 'ADMIN',
      regions: [],
      kioskIds: [],
    });
    await this.store.createUser({
      ...base,
      ...DEMO_USERS.supervisor,
      role: 'SUPERVISOR',
      regions: ['Abidjan'],
      kioskIds: [],
    });
    const kiosks: Kiosk[] = [];
    const agents: User[] = [];
    for (const [i, p] of DEMO_POINTS.entries()) {
      const k = await this.store.createKiosk({ ...p, companyId: company.id });
      kiosks.push(k);
      agents.push(
        await this.store.createUser({
          ...base,
          name: AGENT_NAMES[i],
          phone: DEMO_USERS.agents[i],
          role: 'AGENT',
          regions: [],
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
            kycRequired: op.amount >= this.config.kyc.idRequiredFromXof,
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
      const scale = i === 4 ? 0.35 : 1; // San-Pédro starts the day short of float
      await post(
        { type: 'CAPITAL_DEPOSIT', amount: funding.CASH, occurredAt: at(0) },
        admin,
      );
      for (const op of OPERATORS) {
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
        const operator: Operator = OPERATORS[Math.floor(rand() * 4)];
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
    }
    this.log.log(
      `Demo company seeded: ${kiosks.length} points of sale, PIN ${DEMO_PIN} for every user`,
    );
    return { company, kiosks, admin, agents };
  }
}
