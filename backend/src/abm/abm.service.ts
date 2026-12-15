import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { assertRole, canAccessKiosk } from '../auth/access.js';
import { AuditService } from '../auth/audit.service.js';
import type { RequestMeta } from '../auth/audit.service.js';
import { BUSINESS_CONFIG } from '../config.js';
import type { BusinessConfig } from '../config.js';
import { estimateCommission } from '../domain/commission.js';
import { balanceOf, postingsFor } from '../domain/ledger.js';
import { floatAccount, machineAccount } from '../domain/types.js';
import { dayRange } from '../kiosks/day.js';
import { LedgerStore } from '../store/ledger-store.js';
import type { User } from '../store/ledger-store.js';
import {
  AbmReport,
  abmHealth,
  cashInMachine,
  dispensedSince,
  reportChanges,
} from './abm-health.js';
import {
  ReplayGuard,
  newDeviceKey,
  openKey,
  sealKey,
  verifySignature,
} from './abm-signature.js';
import { AbmStore } from './abm-store.js';
import type { AbmCommandType, AbmDevice } from './abm-store.js';
import { envNumber } from '../env.js';

export interface RegisterAbmDto {
  kioskId: string;
  platformCode: string;
  serial: string;
  model: string;
}

/** Who recorded an operation the machine reported by itself. */
export const DEVICE_ACTOR = 'device:';

/**
 * The link between the platform and the company's ABMs. Each machine's gateway
 * sends a signed heartbeat (state, cassettes, dispensed counter, faults) and
 * picks up commands from head office. Cash paid out is posted to the ledger
 * automatically, so nobody types counter readings for a connected machine.
 */
@Injectable()
export class AbmService {
  private readonly replay = new ReplayGuard();
  readonly offlineAfterMs =
    envNumber('ABM_OFFLINE_SECONDS', 180, { min: 30, max: 3600 }) * 1000;

  constructor(
    private readonly abm: AbmStore,
    private readonly store: LedgerStore,
    private readonly audit: AuditService,
    @Inject(BUSINESS_CONFIG) private readonly config: BusinessConfig,
  ) {}

  // ---------- head office and agents ----------

  async register(user: User, dto: RegisterAbmDto, meta?: RequestMeta) {
    assertRole(user, 'ADMIN');
    const kiosk = await this.store.getKiosk(dto.kioskId);
    if (!kiosk || kiosk.companyId !== user.companyId)
      throw new NotFoundException('point of sale not found');
    const platform = (await this.store.listPlatforms(user.companyId)).find(
      (p) => p.code === dto.platformCode,
    );
    if (!platform || platform.kind !== 'ABM')
      throw new UnprocessableEntityException(
        `${dto.platformCode} is not an ABM platform`,
      );
    if (await this.abm.findBySerial(dto.serial))
      throw new ConflictException(
        `machine ${dto.serial} is already registered`,
      );
    const key = newDeviceKey();
    const device = await this.abm.create({
      ...dto,
      companyId: user.companyId,
      sealedKey: sealKey(key),
      enabled: true,
      createdAt: new Date().toISOString(),
      lastSeenAt: null,
      report: null,
      lastCounter: null,
    });
    await this.audit.log(
      user,
      'ABM_REGISTERED',
      dto.serial,
      { kiosk: kiosk.code },
      meta,
    );
    // The key is shown once, to be entered in the machine's gateway.
    return { device: await this.view(device), key };
  }

  async rotateKey(user: User, id: string, meta?: RequestMeta) {
    assertRole(user, 'ADMIN');
    const d = await this.device(user, id);
    const key = newDeviceKey();
    await this.abm.update(d.id, { sealedKey: sealKey(key) });
    await this.audit.log(user, 'ABM_KEY_ROTATED', d.serial, undefined, meta);
    return { key };
  }

  async setEnabled(
    user: User,
    id: string,
    enabled: boolean,
    meta?: RequestMeta,
  ) {
    assertRole(user, 'ADMIN');
    const d = await this.device(user, id);
    await this.abm.update(d.id, { enabled });
    await this.audit.log(
      user,
      enabled ? 'ABM_ENABLED' : 'ABM_DISABLED',
      d.serial,
      undefined,
      meta,
    );
    return this.view(await this.device(user, id));
  }

  async command(
    user: User,
    id: string,
    type: AbmCommandType,
    meta?: RequestMeta,
  ) {
    assertRole(user, 'ADMIN');
    const d = await this.device(user, id);
    if (!d.enabled)
      throw new UnprocessableEntityException('this machine is disabled');
    const cmd = await this.abm.addCommand({
      deviceId: d.id,
      type,
      status: 'PENDING',
      issuedBy: user.id,
      issuedAt: new Date().toISOString(),
    });
    await this.abm.addEvent({
      deviceId: d.id,
      at: cmd.issuedAt,
      kind: `COMMAND_${type}`,
    });
    await this.audit.log(
      user,
      `ABM_COMMAND_${type}`,
      d.serial,
      undefined,
      meta,
    );
    return cmd;
  }

  /** Machines at the points the user may see (head office: all). */
  async list(user: User) {
    const kiosks = new Map(
      (await this.store.listKiosks(user.companyId)).map((k) => [k.id, k]),
    );
    const out = [];
    for (const d of await this.abm.list(user.companyId)) {
      const k = kiosks.get(d.kioskId);
      if (k && canAccessKiosk(user, k)) out.push(await this.view(d));
    }
    const order = [
      'NOT_CONNECTED',
      'OFFLINE',
      'FAULT',
      'OUT_OF_SERVICE',
      'LOW_CASH',
      'OK',
    ];
    return out.sort(
      (a, b) => order.indexOf(a.health) - order.indexOf(b.health),
    );
  }

  async detail(user: User, id: string) {
    const d = await this.device(user, id);
    return {
      ...(await this.view(d)),
      events: await this.abm.events(d.id, 30),
      commands: (await this.abm.commands(d.id)).slice(0, 10),
    };
  }

  /** True when a connected machine reports withdrawals for this point and platform. */
  async isConnected(kioskId: string, platformCode: string) {
    const company = (await this.store.getKiosk(kioskId))?.companyId;
    if (!company) return false;
    return (await this.abm.list(company)).some(
      (d) =>
        d.kioskId === kioskId &&
        d.platformCode === platformCode &&
        d.enabled &&
        d.lastSeenAt,
    );
  }

  /**
   * The point's machine that can serve customers right now (connected, in
   * service, no fault), with the cash it holds by the books; null if none.
   */
  async servingMachine(kioskId: string, now = Date.now()) {
    const company = (await this.store.getKiosk(kioskId))?.companyId;
    if (!company) return null;
    const balances = await this.store.balances(kioskId);
    for (const d of await this.abm.list(company)) {
      if (d.kioskId !== kioskId || !d.enabled) continue;
      const health = abmHealth(d.report, d.lastSeenAt, now, {
        offlineAfterMs: this.offlineAfterMs,
        lowCash: this.lowCashFor(d.platformCode),
      });
      if (health === 'OK' || health === 'LOW_CASH')
        return {
          device: d,
          health,
          cash: balanceOf(balances, machineAccount(d.platformCode)),
          /** Smallest note the machine can pay, so withdrawals are a multiple of it. */
          smallestNote: Math.min(
            ...(d.report?.cassettes ?? [])
              .filter((c) => c.count > 0)
              .map((c) => c.denomination),
            5_000,
          ),
        };
    }
    return null;
  }

  /** Why the point has no machine to serve customers, in a few words. */
  async unavailableReason(kioskId: string, now = Date.now()) {
    const company = (await this.store.getKiosk(kioskId))?.companyId;
    if (!company) return 'NO_MACHINE';
    const mine = (await this.abm.list(company)).filter(
      (d) => d.kioskId === kioskId,
    );
    if (!mine.length) return 'NO_MACHINE';
    const d = mine[0];
    if (!d.enabled) return 'OUT_OF_SERVICE';
    return abmHealth(d.report, d.lastSeenAt, now, {
      offlineAfterMs: this.offlineAfterMs,
      lowCash: this.lowCashFor(d.platformCode),
    });
  }

  /** A paid order has already moved the counter: the next heartbeat must not post it again. */
  /** Other points whose machine serves customers now (to send a customer there). */
  /**
   * Working GABs elsewhere in the network, nearest first (by commune centre
   * until points carry GPS positions), for a customer the point cannot serve.
   */
  async servingElsewhere(companyId: string, exceptKioskId?: string) {
    const kiosks = await this.store.listKiosks(companyId);
    const from = kiosks.find((k) => k.id === exceptKioskId)?.commune;
    const out = [];
    for (const k of kiosks) {
      if (!k.active || k.id === exceptKioskId) continue;
      const m = await this.servingMachine(k.id);
      if (m)
        out.push({
          kioskId: k.id,
          name: k.name,
          code: k.code,
          commune: k.commune,
          cash: m.cash,
          km: communeDistanceKm(from, k.commune),
        });
    }
    return out.sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9));
  }

  async creditCounter(device: AbmDevice, amount: number) {
    if (device.lastCounter !== null)
      await this.abm.update(device.id, {
        lastCounter: device.lastCounter + amount,
      });
  }

  // ---------- the machine's gateway ----------

  async authenticate(
    serial: string,
    timestamp: string,
    body: string,
    signature: string,
  ) {
    const d = serial ? await this.abm.findBySerial(serial) : undefined;
    if (!d || !d.enabled)
      throw new UnauthorizedException('unknown or disabled machine');
    const result = verifySignature(
      openKey(d.sealedKey),
      timestamp,
      body,
      signature,
    );
    if (result === 'stale')
      throw new UnauthorizedException('timestamp too far from server time');
    if (result === 'bad') throw new UnauthorizedException('bad signature');
    if (!this.replay.check(signature))
      throw new UnauthorizedException('request replayed');
    return d;
  }

  /** Stores the report, posts new withdrawals, and hands over pending commands. */
  async heartbeat(device: AbmDevice, report: AbmReport, now = new Date()) {
    const at = now.toISOString();
    for (const kind of reportChanges(device.report, report))
      await this.abm.addEvent({ deviceId: device.id, at, kind });

    const { amount, reset } = dispensedSince(
      device.lastCounter,
      report.dispensedCounter,
    );
    if (reset)
      await this.abm.addEvent({
        deviceId: device.id,
        at,
        kind: 'COUNTER_RESET',
      });
    if (amount > 0) {
      const op = {
        clientId: `abm:${device.id}:${report.dispensedCounter}`,
        type: 'ABM_DISPENSED' as const,
        operator: device.platformCode,
        amount,
        occurredAt: at,
        recordedBy: `${DEVICE_ACTOR}${device.serial}`,
      };
      if (!(await this.store.findOperation(device.kioskId, op.clientId))) {
        await this.store.recordOperation(
          {
            ...op,
            kioskId: device.kioskId,
            kycRequired: false,
            commissionEstimate: estimateCommission(
              this.config.commissions,
              op.operator,
              op.type,
              amount,
            ),
          },
          postingsFor(op),
        );
        await this.abm.addEvent({
          deviceId: device.id,
          at,
          kind: 'DISPENSED',
          amount,
        });
      }
    }
    await this.abm.update(device.id, {
      report,
      lastSeenAt: at,
      lastCounter: report.dispensedCounter,
    });

    const pending = (await this.abm.commands(device.id)).filter(
      (c) => c.status === 'PENDING',
    );
    for (const c of pending)
      await this.abm.updateCommand(c.id, { status: 'SENT' });
    return {
      serverTime: at,
      commands: pending.map((c) => ({ id: c.id, type: c.type })),
    };
  }

  async acknowledge(
    device: AbmDevice,
    commandId: string,
    ok: boolean,
    message?: string,
  ) {
    const c = (await this.abm.commands(device.id)).find(
      (x) => x.id === commandId,
    );
    if (!c) throw new NotFoundException('unknown command');
    const at = new Date().toISOString();
    await this.abm.updateCommand(c.id, {
      status: ok ? 'DONE' : 'FAILED',
      answeredAt: at,
      message,
    });
    await this.abm.addEvent({
      deviceId: device.id,
      at,
      kind: `COMMAND_${ok ? 'DONE' : 'FAILED'}_${c.type}`,
    });
    return { ok: true };
  }

  // ---------- helpers ----------

  private async device(user: User, id: string) {
    const d = await this.abm.get(id);
    if (!d || d.companyId !== user.companyId)
      throw new NotFoundException('machine not found');
    const k = await this.store.getKiosk(d.kioskId);
    if (!k || !canAccessKiosk(user, k))
      throw new ForbiddenException('no access to this machine');
    return d;
  }

  lowCashFor(platformCode: string) {
    return (
      this.config.lowFloat[machineAccount(platformCode)] ??
      envNumber('ABM_LOW_CASH_XOF', 500_000, { min: 0, max: 100_000_000 })
    );
  }

  async view(d: AbmDevice, now = Date.now()) {
    const k = await this.store.getKiosk(d.kioskId);
    const balances = await this.store.balances(d.kioskId);
    const ledgerCash = balanceOf(balances, machineAccount(d.platformCode));
    const reported = d.report ? cashInMachine(d.report.cassettes) : null;
    const [from, to] = dayRange(new Date(now).toISOString().slice(0, 10));
    const today = await this.store.listOperations(d.kioskId, from, to);
    const sum = (pick: (o: (typeof today)[number]) => boolean) =>
      today.filter(pick).reduce((s, o) => s + o.amount, 0);
    const dispensedToday = sum(
      (o) => o.type === 'ABM_DISPENSED' && o.operator === d.platformCode,
    );
    const codeDepositsToday = sum(
      (o) => o.type === 'CASH_IN' && o.viaMachine === d.platformCode,
    );
    const codeWithdrawalsToday = sum(
      (o) => o.type === 'CASH_OUT' && o.viaMachine === d.platformCode,
    );
    // Customers who served themselves at the machine (no agent).
    const selfServiceToday = sum(
      (o) =>
        o.viaMachine === d.platformCode &&
        o.recordedBy.startsWith(DEVICE_ACTOR) &&
        (o.type === 'CASH_IN' || o.type === 'CASH_OUT'),
    );
    const pending = (await this.abm.commands(d.id)).filter(
      (c) => c.status === 'PENDING' || c.status === 'SENT',
    ).length;
    return {
      id: d.id,
      serial: d.serial,
      model: d.model,
      platformCode: d.platformCode,
      kioskId: d.kioskId,
      kioskCode: k?.code,
      kioskName: k?.name,
      commune: k?.commune,
      enabled: d.enabled,
      lastSeenAt: d.lastSeenAt,
      health: d.enabled
        ? abmHealth(d.report, d.lastSeenAt, now, {
            offlineAfterMs: this.offlineAfterMs,
            lowCash: this.lowCashFor(d.platformCode),
          })
        : ('OUT_OF_SERVICE' as const),
      state: d.report?.state ?? null,
      faults: d.report?.faults ?? [],
      doorOpen: d.report?.doorOpen ?? false,
      cassettes: d.report?.cassettes ?? [],
      dispensedCounter: d.report?.dispensedCounter ?? null,
      cashReported: reported,
      cashLedger: ledgerCash,
      /** Reported minus expected: anything but 0 needs a count at the machine. */
      cashGap: reported === null ? null : reported - ledgerCash,
      owedByBank: balanceOf(balances, floatAccount(d.platformCode)),
      dispensedToday,
      /** Customers' deposits taken by the machine with an agent's code. */
      codeDepositsToday,
      /** Customers' mobile money withdrawals paid by the machine with an agent's code. */
      codeWithdrawalsToday,
      /** Part of the two above done by customers alone at the machine. */
      selfServiceToday,
      lowCashThreshold: this.lowCashFor(d.platformCode),
      pendingCommands: pending,
    };
  }
}

/** Approximate centres of Abidjan's communes (lat, lon). */
const COMMUNE_CENTRES: Record<string, [number, number]> = {
  abobo: [5.4237, -4.0204],
  adjame: [5.3667, -4.0167],
  anyama: [5.4947, -4.0518],
  attecoube: [5.3369, -4.0436],
  bingerville: [5.355, -3.8853],
  cocody: [5.3602, -3.9677],
  koumassi: [5.2985, -3.9445],
  marcory: [5.3036, -3.9832],
  plateau: [5.3237, -4.0225],
  'port-bouet': [5.2562, -3.9262],
  songon: [5.3167, -4.25],
  treichville: [5.2928, -4.0128],
  yopougon: [5.3364, -4.0894],
};

const norm = (c: string) =>
  c
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '-');

/** Straight-line distance between two communes' centres, rounded to 0.1 km. */
export function communeDistanceKm(a?: string | null, b?: string | null) {
  const p = a ? COMMUNE_CENTRES[norm(a)] : undefined;
  const q = b ? COMMUNE_CENTRES[norm(b)] : undefined;
  if (!p || !q) return null;
  const rad = Math.PI / 180;
  const x = (q[1] - p[1]) * rad * Math.cos(((p[0] + q[0]) / 2) * rad);
  const y = (q[0] - p[0]) * rad;
  return Math.round(Math.sqrt(x * x + y * y) * 6371 * 10) / 10;
}
