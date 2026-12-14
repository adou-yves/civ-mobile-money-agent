#!/usr/bin/env node
// Plays one ABM gateway over HTTP, exactly as a real machine would talk to the API.
// Usage: node tools/abm-sim/sim.mjs <serial> <key> [api] [seconds]
//   demo: node tools/abm-sim/sim.mjs GAB-PLA-0001 demo-key-GAB-PLA-0001
// Start the API with ABM_SIMULATOR=false so this script is the only one driving the machine.
import { createHmac } from 'node:crypto';

const [serial, key, api = 'http://localhost:3000', every = '20'] = process.argv.slice(2);
if (!serial || !key) {
  console.error('usage: sim.mjs <serial> <key> [api] [seconds]');
  process.exit(1);
}

let cassettes = [
  { position: 1, denomination: 10_000, count: 150 },
  { position: 2, denomination: 5_000, count: 200 },
];
let counter = 0;
let state = 'IN_SERVICE';

async function call(path, body) {
  const raw = JSON.stringify(body);
  const at = new Date().toISOString();
  const res = await fetch(`${api}/v1/abm/gateway/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-abm-serial': serial,
      'x-abm-timestamp': at,
      'x-abm-signature': createHmac('sha256', key).update(`${at}.${raw}`).digest('hex'),
    },
    body: raw,
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

function withdraw(amount) {
  let left = amount;
  const next = cassettes.map((c) => ({ ...c }));
  for (const c of next) {
    const n = Math.min(c.count, Math.floor(left / c.denomination));
    c.count -= n;
    left -= n * c.denomination;
  }
  if (left) return false;
  cassettes = next;
  counter += amount;
  return true;
}

async function beat() {
  if (state === 'IN_SERVICE' && Math.random() < 0.6) {
    const amount = [10_000, 20_000, 50_000, 100_000][Math.floor(Math.random() * 4)];
    if (withdraw(amount)) console.log(`paid out ${amount} F`);
  }
  const { commands } = await call('heartbeat', {
    state, cassettes, dispensedCounter: counter, faults: [], doorOpen: false,
  });
  for (const c of commands) {
    if (c.type === 'OUT_OF_SERVICE') state = 'OUT_OF_SERVICE';
    if (c.type === 'IN_SERVICE') state = 'IN_SERVICE';
    await call(`commands/${c.id}/ack`, { ok: true });
    console.log(`command ${c.type} done`);
  }
}

console.log(`${serial} connected to ${api}, heartbeat every ${every} s`);
await beat();
setInterval(() => beat().catch((e) => console.error(e.message)), Number(every) * 1000);
