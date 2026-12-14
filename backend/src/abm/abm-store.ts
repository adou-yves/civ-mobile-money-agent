import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AbmReport } from './abm-health.js';

/** An Automated Banking Machine connected to the platform through its gateway. */
export interface AbmDevice {
  id: string;
  companyId: string;
  kioskId: string;
  /** The ABM platform it belongs to (ledger accounts MACHINE_<code>, FLOAT_<code>). */
  platformCode: string;
  /** Manufacturer serial number, sent in X-ABM-Serial. */
  serial: string;
  model: string;
  /** Device key, encrypted at rest. */
  sealedKey: string;
  /** A disabled machine is refused by the gateway (lost, stolen, decommissioned). */
  enabled: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  report: AbmReport | null;
  /** Dispensed counter at the last heartbeat, to post only what is new. */
  lastCounter: number | null;
}

export const ABM_COMMANDS = [
  'OUT_OF_SERVICE',
  'IN_SERVICE',
  'SEND_STATUS',
] as const;
export type AbmCommandType = (typeof ABM_COMMANDS)[number];

export interface AbmCommand {
  id: string;
  deviceId: string;
  type: AbmCommandType;
  /** PENDING until the machine fetches it, SENT, then DONE or FAILED once it answers. */
  status: 'PENDING' | 'SENT' | 'DONE' | 'FAILED';
  issuedBy: string;
  issuedAt: string;
  answeredAt?: string;
  message?: string;
}

export interface AbmEvent {
  deviceId: string;
  at: string;
  /** CONNECTED, STATE_FAULT, FAULT:<text>, DOOR_OPENED, DISPENSED, COMMAND_DONE... */
  kind: string;
  amount?: number;
}

/** Persistence boundary for machines; PostgreSQL schema in db/migrations/004_abm_devices.sql. */
export abstract class AbmStore {
  abstract create(d: Omit<AbmDevice, 'id'>): Promise<AbmDevice>;
  abstract get(id: string): Promise<AbmDevice | undefined>;
  abstract findBySerial(serial: string): Promise<AbmDevice | undefined>;
  abstract list(companyId: string): Promise<AbmDevice[]>;
  abstract update(
    id: string,
    patch: Partial<Omit<AbmDevice, 'id' | 'companyId'>>,
  ): Promise<AbmDevice>;
  abstract addCommand(c: Omit<AbmCommand, 'id'>): Promise<AbmCommand>;
  abstract commands(deviceId: string): Promise<AbmCommand[]>;
  abstract updateCommand(
    id: string,
    patch: Partial<AbmCommand>,
  ): Promise<AbmCommand>;
  abstract addEvent(e: AbmEvent): Promise<void>;
  abstract events(deviceId: string, limit: number): Promise<AbmEvent[]>;
}

@Injectable()
export class InMemoryAbmStore extends AbmStore {
  private devices = new Map<string, AbmDevice>();
  private cmds = new Map<string, AbmCommand>();
  private log: AbmEvent[] = [];

  async create(d: Omit<AbmDevice, 'id'>) {
    const device = { ...d, id: randomUUID() };
    this.devices.set(device.id, device);
    return device;
  }
  async get(id: string) {
    return this.devices.get(id);
  }
  async findBySerial(serial: string) {
    return [...this.devices.values()].find((d) => d.serial === serial);
  }
  async list(companyId: string) {
    return [...this.devices.values()].filter((d) => d.companyId === companyId);
  }
  async update(
    id: string,
    patch: Partial<Omit<AbmDevice, 'id' | 'companyId'>>,
  ) {
    const d = this.devices.get(id);
    if (!d) throw new Error(`unknown machine ${id}`);
    Object.assign(d, patch);
    return d;
  }
  async addCommand(c: Omit<AbmCommand, 'id'>) {
    const cmd = { ...c, id: randomUUID() };
    this.cmds.set(cmd.id, cmd);
    return cmd;
  }
  async commands(deviceId: string) {
    return [...this.cmds.values()]
      .filter((c) => c.deviceId === deviceId)
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  }
  async updateCommand(id: string, patch: Partial<AbmCommand>) {
    const c = this.cmds.get(id);
    if (!c) throw new Error(`unknown command ${id}`);
    Object.assign(c, patch);
    return c;
  }
  async addEvent(e: AbmEvent) {
    this.log.push(e);
  }
  async events(deviceId: string, limit: number) {
    return this.log
      .filter((e) => e.deviceId === deviceId)
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, limit);
  }
}
