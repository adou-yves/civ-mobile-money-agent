#!/usr/bin/env node
// Plays one ABM gateway over HTTP, exactly as a real machine would talk to the API.
// Usage: node tools/abm-sim/sim.mjs <serial> <key> [api] [seconds]
//   demo: node tools/abm-sim/sim.mjs GAB-PLA-0001 demo-key-GAB-PLA-0001
// While it runs, type an agent's 6-digit code and Enter: the machine takes the
// customer's notes (deposit) or pays them (withdrawal), as at a real machine.
// Self-service, no agent:  dep <wallet> <phone or QR text> <amount inserted>
//                          wd <wallet> <phone or QR text> <amount> [PROMPT|OTP|QR]
//                          otp <6 digits>   (the SMS code, for a withdrawal paid by OTP)
// Start the API with ABM_SIMULATOR=false so this script is the only one driving the machine.
import { createHmac } from 'node:crypto';
import { createInterface } from 'node:readline';

const [serial, key, api = 'http://localhost:3000', every = '20'] = process.argv.slice(2);
if (!serial || !key) {
  console.error('usage: sim.mjs <serial> <key> [api] [seconds]');
  process.exit(1);
}

let cassettes = [
  { position: 1, denomination: 10_000, count: 150 },
  { position: 2, denomination: 5_000, count: 200 },
  { position: 3, denomination: 1_000, count: 300 },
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

/** A customer types an agent's code at the machine. */
async function useCode(code) {
  const job = await call('orders/redeem', { code });
  console.log(`code ok: ${job.kind} ${job.amount} F on ${job.wallet}`);
  if (job.kind === 'WITHDRAWAL') {
    if (!withdraw(job.amount)) {
      await call(`orders/${job.id}/complete`, { ok: false, message: 'not enough notes' });
      return console.log('could not pay: reported as failed');
    }
  } else {
    // Recyclers put deposited notes back into the cassettes.
    cassettes[0].count += Math.floor(job.amount / 10_000);
    cassettes[1].count += Math.floor((job.amount % 10_000) / 5_000);
    cassettes[2].count += Math.round((job.amount % 5_000) / 1_000);
  }
  await call(`orders/${job.id}/complete`, { ok: true, amount: job.amount });
  console.log(job.kind === 'WITHDRAWAL' ? 'notes paid' : 'notes taken');
}

/** Self-service: the customer identifies by number or wallet QR, then deposits or withdraws. */
let pending;
const who = (v) => (/^(\+225)?0\d{9}$/.test(v) ? { msisdn: v.slice(-10) } : { qr: v });
async function selfService([cmd, operator, id, amount, payMethod]) {
  if (cmd === 'otp') {
    const r = await call(`self/${pending}/otp`, { otp: operator });
    return r.status === 'AT_MACHINE' ? finishSelf(r) : console.log(`payment ${r.status}`);
  }
  const kind = cmd === 'dep' ? 'DEPOSIT' : 'WITHDRAWAL';
  const r = await call('self/start', {
    kind, operator: operator.toUpperCase(), ...who(id),
    ...(kind === 'WITHDRAWAL' ? { amount: Number(amount), payMethod } : {}),
  });
  if (kind === 'DEPOSIT') {
    const n = Math.min(Number(amount), r.amount);
    console.log(`insert up to ${r.amount} F; counted ${n} F`);
    return finishSelf({ ...r, amount: n });
  }
  pending = r.id;
  const p = r.payment;
  if (p.method === 'QR') console.log(`scan this in the wallet app: ${p.qrPayload}`);
  if (p.method === 'OTP') console.log('type: otp <code received by SMS>');
  if (p.method === 'PROMPT') console.log('approve the request on the phone...');
  if (p.method === 'OTP') return;
  for (let t = 0; t < 60; t++) {
    await new Promise((ok) => setTimeout(ok, 2000));
    const s = await call(`self/${r.id}/status`, {});
    if (s.status === 'AT_MACHINE') return finishSelf(s);
    if (s.status !== 'AWAITING_PAYMENT') return console.log(`payment ${s.status}`);
  }
  await call(`self/${r.id}/cancel`, {});
  console.log('not paid in time: cancelled');
}
async function finishSelf(o) {
  if (o.kind === 'WITHDRAWAL' && !withdraw(o.amount)) {
    await call(`orders/${o.id}/complete`, { ok: false, message: 'not enough notes' });
    return console.log('could not pay: reported as failed (the agent is alerted)');
  }
  const r = await call(`orders/${o.id}/complete`, { ok: true, amount: o.amount });
  console.log(o.kind === 'WITHDRAWAL' ? 'notes paid' : `notes taken, e-money ${r.status === 'DONE' ? 'sent' : 'to send by the agent'}`);
}

console.log(`${serial} connected to ${api}, heartbeat every ${every} s`);
console.log('type a 6-digit code and Enter to play a customer at the machine');
createInterface({ input: process.stdin }).on('line', (l) => {
  const code = l.trim();
  if (/^\d{6}$/.test(code)) useCode(code).catch((e) => console.error(e.message));
  else if (/^(dep|wd|otp)\b/.test(code)) selfService(code.split(/\s+/)).catch((e) => console.error(e.message));
});
await beat();
setInterval(() => beat().catch((e) => console.error(e.message)), Number(every) * 1000);
