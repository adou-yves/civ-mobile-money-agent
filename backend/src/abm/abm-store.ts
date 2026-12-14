import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AbmReport } from './abm-health.js';
import type { PayMethod } from '../wallets/wallet-gateway.js';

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

export const ORDER_KINDS = ['DEPOSIT', 'WITHDRAWAL'] as const;
export type OrderKind = (typeof ORDER_KINDS)[number];

/**
 * WAITING: code issued, customer on the way to the machine.
 * AT_MACHINE: the machine accepted the code and is taking or paying the notes.
 * TO_SEND: deposit only, the machine has the notes; the agent sends the e-money.
 * DONE; CANCELLED by the agent; EXPIRED code not used in time;
 * FAILED: the machine could not finish (notes refused, jam...), or the
 * customer's e-money payment failed.
 * AWAITING_PAYMENT: withdrawal, the customer is paying the e-money (QR, SMS
 * code or approval on their phone); the notes come once it is paid.
 */
export const ORDER_STATUSES = [
  'AWAITING_PAYMENT',
  'WAITING',
  'AT_MACHINE',
  'TO_SEND',
  'DONE',
  'CANCELLED',
  'EXPIRED',
  'FAILED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * AGENT: prepared by the agent, who gives the customer a code for the machine.
 * SELF: started by the customer alone at the machine (self-service).
 */
export type OrderChannel = 'AGENT' | 'SELF';

/**
 * A deposit or withdrawal served by the point's ABM: prepared by the agent
 * (who gives the customer a one-time code) or started by the customer alone at
 * the machine. Either way the agent never touches the notes.
 */
export interface AbmOrder {
  id: string;
  channel: OrderChannel;
  /** Withdrawal paid through the operator (QR, SMS code, approval on the phone). */
  payment?: {
    method: PayMethod;
    collectionId: string;
    status: 'PENDING' | 'SUCCEEDED' | 'FAILED';
    qrPayload?: string;
    failure?: string;
  };
  /** Deposit: e-money sent to the customer's wallet by the platform. */
  payout?: {
    status: 'SUCCEEDED' | 'FAILED';
    reference?: string;
    failure?: string;
  };
  /** Sent by the app so a retried request never creates two orders. */
  clientId: string;
  companyId: string;
  kioskId: string;
  kind: OrderKind;
  /** The wallet the e-money moves on (ORANGE, MTN...). */
  operator: string;
  /** The ABM platform of the machine that serves it (ledger MACHINE_<code>). */
  machinePlatform: string;
  amount: number;
  /** HMAC of the code, to find the order from the code typed at the machine. */
  codeHash: string;
  /** The code, encrypted, so the agent's screen can show it again. */
  sealedCode: string;
  status: OrderStatus;
  customer?: { phone?: string; idType?: string; idNumber?: string };
  /** WITHDRAWAL: reference of the customer's e-money transfer to the agent. */
  operatorRef?: string;
  /** DEPOSIT: reference of the agent's e-money transfer to the customer. */
  sentRef?: string;
  /** Notes the machine actually took or paid. */
  cashAmount?: number;
  deviceId?: string;
  message?: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  updatedAt: string;
  /** Codes issued for this order, so a reissue is visible. */
  codesIssued: number;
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
  abstract addOrder(o: Omit<AbmOrder, 'id'>): Promise<AbmOrder>;
  abstract getOrder(id: string): Promise<AbmOrder | undefined>;
  abstract orders(kioskId: string): Promise<AbmOrder[]>;
  abstract updateOrder(id: string, patch: Partial<AbmOrder>): Promise<AbmOrder>;
}

@Injectable()
export class InMemoryAbmStore extends AbmStore {
  private devices = new Map<string, AbmDevice>();
  private cmds = new Map<string, AbmCommand>();
  private log: AbmEvent[] = [];
  private orderMap = new Map<string, AbmOrder>();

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
  async addOrder(o: Omit<AbmOrder, 'id'>) {
    const order = { ...o, id: randomUUID() };
    this.orderMap.set(order.id, order);
    return order;
  }
  async getOrder(id: string) {
    return this.orderMap.get(id);
  }
  async orders(kioskId: string) {
    return [...this.orderMap.values()]
      .filter((o) => o.kioskId === kioskId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async updateOrder(id: string, patch: Partial<AbmOrder>) {
    const o = this.orderMap.get(id);
    if (!o) throw new Error(`unknown order ${id}`);
    Object.assign(o, patch);
    return o;
  }
}
