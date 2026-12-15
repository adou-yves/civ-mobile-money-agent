# Kiosque Mobile Money (Côte d'Ivoire)

Back office for a company that runs a network of points of sale in Côte d'Ivoire (Abidjan for now; other regions can be added), each serving mobile money (Orange Money, MTN MoMo, Moov Money, Wave) and, where installed, an ABM (Automated Banking Machine, GAB) that the company services. The ABMs are deposit-and-withdrawal machines (cash recyclers) that **work with the agents**: the agent prepares a customer's deposit or withdrawal in the app and gives a one-time code; the customer types it at the machine, which takes or pays the notes. The agent handles the e-money only, **never the cash**: there is no cash drawer at the points. When a point's GAB is down, the app lists the nearest working GABs (counter cash can be allowed as a fallback with `COUNTER_CASH=fallback`). Agents see their floats and the machine's cash and close the day. Head office follows every point live, gets low-balance alerts, moves cash or float between points, edits or closes points, configures platforms and manages staff.

Two editions, one code base (`EDITION`):

| Edition | Who serves the customer | Notes |
| --- | --- | --- |
| `agents` (default) | The agent gives a code for the point's GAB, or the customer serves themselves below the ID threshold | No cash at the counter; nearest working GABs when a GAB is down |
| `gab` | The customer alone at the GAB, paying or receiving e-money by QR, SMS code or phone approval | No agents: head office only. ID read by the machine from 100 000 F, up to 1 000 000 F (`ABM_SELF_MAX_XOF`) |

The first version (counter cash as fallback, three GABs) is kept on branch `v1-agents-gab`.

Two levels only:

| Role | Sees | Can |
| --- | --- | --- |
| Siège (head office, `ADMIN`) | All points | Everything: open, edit and close points; add or switch off platforms (incl. ABM); staff and PINs; transfers; capital; security journal |
| Agent | Their own open point | Serve deposits and withdrawals through the machine with codes (no counter cash), record operations, see today's activity and their ABM's live status, end-of-day close, change own PIN |

| Agent | Head office | ABMs |
| --- | --- | --- |
| ![Agent home](docs/screenshots/02-agent-home.png) | ![Head office home](docs/screenshots/20-dashboard.png) | ![ABM status](docs/screenshots/27-abm-list.png) |

| Deposit code | GAB down: nearest working GABs | GAB-only edition: head office |
| --- | --- | --- |
| ![Deposit code](docs/screenshots/06-deposit-code.png) | ![Nearest GABs](docs/screenshots/18-gab-down-nearest.png) | ![GAB edition](docs/screenshots/g02-dashboard.png) |

The app **records** operations; it does not execute them. Cash-in and cash-out still happen on each operator's own agent app or USSD. This keeps the product outside BCEAO payment-service licensing for the MVP. See [docs/PLAN.md](docs/PLAN.md) for the product plan and regulatory notes, and [docs/screenshots](docs/screenshots) for every screen.

| Folder | What | Stack |
| --- | --- | --- |
| [`backend/`](backend) | REST API: kiosks, double-entry ledger, operations, offline sync, reconciliation, daily report | NestJS 12, TypeScript, Zod, Vitest |
| [`app/`](app) | Agent app (Android first; also builds for iOS and web) | Flutter 3.50, offline queue |

## Security

- Sign-in with phone number and a **6-digit PIN**; trivial PINs (repeated digits, sequences, common PINs, part of the phone number) are refused. PINs are hashed with scrypt.
- **5 wrong PINs lock the account for 15 minutes**; sign-in attempts are also limited per IP address. Unknown numbers and wrong PINs get the same answer.
- Server-side sessions: **automatic sign-out after 30 minutes without activity** (app and server), logout revokes the session, changing or resetting a PIN signs out every other device.
- New staff and PIN resets get a **temporary PIN that must be changed** at first sign-in; head office can unlock an account by issuing one.
- The token is kept in the phone's secure storage (Android Keystore, iOS Keychain).
- Every sign-in, failure, lockout and change (points, platforms, staff, transfers, capital, day close) goes to an **append-only journal** that head office reads in the app.
- Agents can only reach their own point; every head-office route is refused to agents (tested). Security headers on every response; `AUTH_SECRET` of 32+ characters required in production.
- Settings are checked at start-up: a typo or out-of-range value (`AUTH_MAX_FAILED=five`, `EDITION=GAB`) stops the
  server instead of weakening a rule. With `NODE_ENV=production` it also refuses demo data, `WEB_DIR`, `CORS_ORIGIN=*`,
  the simulated wallet gateway, a missing or shared `ABM_KEY_SECRET` and a leftover `BOOTSTRAP_ADMIN_PIN`
  (`backend/src/env.ts`). The GAB-only edition refuses counter cash and agent accounts. Release builds of the app
  refuse an API address that is not https.

## Run locally

```bash
# API on http://localhost:3000
cd backend
npm install --legacy-peer-deps
npm run start:dev

# App (Android emulator reaches the host at 10.0.2.2)
cd ../app
flutter run --dart-define=API_URL=http://10.0.2.2:3000
```

With `DEMO_SEED=true` (set in `.env.example`) the API starts with a fictional company of five points in Abidjan (Plateau, Adjamé, Yopougon, Cocody, Treichville), one ABM at each (Adjamé's in fault, Cocody's low on cash), and a day of activity. With `EDITION=gab` the same five sites are GABs only, with no agents. Every demo user's PIN is `582417`:

| Phone | User |
| --- | --- |
| 0700000001 | Siège (head office) |
| 0700000101 to 0700000105 | Agents, one per point |

Tests: `npm test && npm run test:e2e` in `backend/`, `flutter test` in `app/`.

## Try it on a Mac (no Flutter needed)

`tools/mac-demo/build-kit.sh <dir> agents|gab` builds `kiosque-demo-mac-<edition>.zip`: the API, the web app and a
browser **GAB screen** (`tools/gab-screen/gab.html`, signed like a real machine) served by one
local server. On the Mac, install Node.js 22+, unzip, right-click `start.command` > Open. The app
opens at http://localhost:3000/ and the GAB screen at http://localhost:3000/gab.html
(demo PIN 582417). `WEB_DIR` is what makes the API serve the web build; leave it unset in production.

Manga-style stories of how the app works, one per edition, are in `docs/manga/` (source and
renderer: `docs/manga/source/`, `tools/demo/render-manga.mjs`). Each comes in English (`agents-page-N.jpg`,
`gab-page-N.jpg`) and French (`agents-fr-page-N.jpg`, `gab-fr-page-N.jpg`); the French books are generated from the
English ones by `tools/demo/translate-manga-fr.py`, so edit the English source and the table there, then re-run it.

## API (v1)

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/v1/auth/login` | Phone + PIN sign-in, returns a session token (401 wrong, 423 locked, 429 throttled) |
| POST | `/v1/auth/logout` | Revoke the session |
| POST | `/v1/auth/change-pin` | Replace a temporary or current PIN |
| GET | `/v1/me` | Signed-in user, company, visible points and platforms |
| POST | `/v1/kiosks` | Open a point of sale (admin) |
| PATCH | `/v1/kiosks/:id` | Edit a point, or close / reopen it with `active` (admin) |
| GET, POST, PATCH | `/v1/platforms` | Platforms: mobile money or ABM (admin to change) |
| POST | `/v1/users/:id/reset-pin` | Temporary PIN, unlock, sign out everywhere (admin) |
| GET | `/v1/audit?day=` | Security journal (admin) |
| GET | `/v1/kiosks` | Points visible to the user |
| GET | `/v1/kiosks/:id/operations?day=` | Operations of the day, newest first |
| GET | `/v1/network/dashboard?day=` | Network view: points, holdings, alerts, totals by operator and region |
| POST | `/v1/transfers` | Move cash or float between two points |
| GET | `/v1/transfers?day=` | Transfers of the day |
| GET, POST, PATCH | `/v1/users` | Staff accounts (admin) |
| GET | `/v1/kiosks/:id/summary` | Balances per account and low-float alerts |
| POST | `/v1/kiosks/:id/operations` | Record one operation (idempotent on `clientId`) |
| POST | `/v1/kiosks/:id/sync` | Upload the device's offline queue |
| POST | `/v1/kiosks/:id/reconciliation` | End-of-day comparison; `post: true` books the variances |
| GET | `/v1/kiosks/:id/reports/daily?day=YYYY-MM-DD` | Totals and commission estimate per operator |
| GET | `/v1/abm/devices` | Connected ABMs: health, cash in cassettes vs ledger, faults, withdrawals today |
| GET | `/v1/abm/devices/:id` | One machine with its timeline and recent commands |
| POST | `/v1/abm/devices` | Connect a machine to a point (admin); returns its key once |
| PATCH | `/v1/abm/devices/:id` | Enable / disable a machine (admin) |
| POST | `/v1/abm/devices/:id/rotate-key` | Issue a new machine key (admin) |
| POST | `/v1/abm/devices/:id/commands` | `OUT_OF_SERVICE`, `IN_SERVICE`, `SEND_STATUS` (admin) |
| POST | `/v1/abm/gateway/heartbeat` | Called by the machine's gateway (signed, see below) |
| POST | `/v1/abm/gateway/commands/:id/ack` | The machine reports a command done or failed |
| POST | `/v1/kiosks/:id/machine-orders` | Agent: prepare a deposit or withdrawal served by the machine; returns the one-time code |
| GET | `/v1/kiosks/:id/machine-orders[/:orderId]` | Open orders and today's, with live status |
| POST | `/v1/kiosks/:id/machine-orders/:orderId/sent` | Deposit: the agent has sent the e-money (`sentRef`) |
| POST | `/v1/kiosks/:id/machine-orders/:orderId/reissue` | Withdrawal not paid (code expired, machine failed): new code |
| POST | `/v1/kiosks/:id/machine-orders/:orderId/cancel` | Cancel an unused code (withdrawal: the customer is refunded) |
| GET | `/v1/kiosks/:id/machine-orders/options` | Payment methods per wallet, self-service limit, automatic transfers |
| POST | `/v1/kiosks/:id/machine-orders/:orderId/otp` | Withdrawal paid by SMS code: the code the customer received |
| POST | `/v1/abm/gateway/orders/redeem` | The machine: the customer typed a code (signed) |
| POST | `/v1/abm/gateway/orders/:id/complete` | The machine: notes taken (amount counted) or paid, or failure |
| POST | `/v1/abm/gateway/self/start` | The machine: self-service deposit or withdrawal (number or wallet QR) |
| POST | `/v1/abm/gateway/self/:id/status`, `/otp`, `/cancel` | The machine: payment status, SMS code typed, customer left |
| GET | `/health` | Liveness |

## Agents and ABMs together: no cash in the agent's hands

At a point whose machine is in service, deposits and withdrawals go through the machine:

- **Deposit (cash-in).** The agent picks the wallet, amount and the number to credit, and gets a
  6-digit code. The customer chooses "Code agent" on the machine, types the code and inserts the
  notes. The machine reports what it counted; the books move (`MACHINE_<ABM>` +A, `FLOAT_<wallet>` −A).
  The agent's screen turns to "Le GAB a reçu X : envoyez la monnaie", the agent sends the e-money
  and enters the operator's reference. A deposit is checked against the float before the code is
  issued, so the e-money is always there to send. The machine takes notes only (multiples of 1 000 F).
- **Withdrawal (cash-out).** The customer first sends the e-money to the agent (withdrawal on the
  agent's number). The agent enters the SMS reference (checked for duplicates), the amount and
  gets a code; the machine pays the notes and the books move (`FLOAT_<wallet>` +A, `MACHINE_<ABM>` −A).
  If the code expires or the machine fails, the order stays open until the agent issues a new code
  or refunds the customer.
- **Codes** are single use, valid `ABM_CODE_MINUTES` (15), work only at the point's own machine,
  are stored as an HMAC (and encrypted for re-display), and five wrong codes lock code entry at
  that machine for 10 minutes.
- **Counter cash** is refused (`COUNTER_CASH=none`, the default; code `NO_CASH`), online or
  offline, and so are agents loading or emptying a machine. When the point's GAB cannot serve, the
  refusal and the point's summary list the working GABs elsewhere, nearest first (by commune
  centre until points carry GPS positions). `COUNTER_CASH=fallback` restores the first version's
  rule (notes at the counter only while the machine cannot serve); `allowed` turns it off.
- `GET /v1/config` (public) tells the apps and the GAB screen the edition, cash policy and limits.
- **Machine cash** is brought and collected by head office or its cash-in-transit company
  (`ABM_REPLENISH`, `ABM_COLLECT`), not by the agent. Deposits refill the cassettes (recycling).
- The agent who prepared the order is accountable for it; the machine's timeline shows each code
  deposit or withdrawal. Head office sees the share of deposits and withdrawals served by machines.

## E-money through the operators: QR, SMS code, phone approval

`WalletGateway` (`backend/src/wallets/`) is the company's link to each operator: it takes e-money
from a customer (collection) and sends e-money to a customer (payout). The demo uses
`SimulatedWalletGateway`; production needs one adapter per operator or an aggregator, on the
company's merchant/distributor accounts.

| Wallet | How the customer pays (withdrawal) | Based on |
|---|---|---|
| Orange Money | SMS/USSD code (OTP), QR | Orange Money Web Payment (Côte d'Ivoire), merchant QR |
| MTN MoMo | Approval on the phone (request to pay), QR | MoMo API "Collections" |
| Moov Money | Approval on the phone | through an aggregator (e.g. CinetPay) |
| Wave | QR (`wave_launch_url`) | Wave Checkout API; payouts by Wave Payout API |

- **Agent withdrawal:** instead of the customer sending e-money to the agent's number, the agent
  picks a method; the order waits in `AWAITING_PAYMENT` (QR on screen, SMS code field, or "waiting
  for approval"). Once the operator confirms, the operator reference is stored and the machine code
  is issued. Three wrong SMS codes and the payment is refused.
- **Deposit:** when the machine has counted the notes, the e-money is sent to the customer's wallet
  automatically (idempotent by order id). If the transfer fails, the order falls back to `TO_SEND`
  and the agent sends it (`WALLET_AUTO_PAYOUT=false` turns automatic transfers off).
- **Customer's QR:** the agent (camera, `mobile_scanner`) or the machine reads the QR shown in the
  customer's wallet app to get their number; each app's QR format is to confirm with the operator.
- **Self-service at the machine:** the customer identifies by number or wallet QR and deposits or
  withdraws alone, below `ABM_SELF_MAX_XOF` (default: just under the ID threshold). Above it the
  machine answers `SEE_AGENT`. These operations are recorded by `device:<serial>`; a failed paid
  withdrawal appears on the agent's screen to give a code or refund.

## ABM link

Each ABM talks to the API through a small gateway (an agent installed on the machine or on the
operator's monitoring server). Every minute it sends a **heartbeat** with its state
(`IN_SERVICE`, `OUT_OF_SERVICE`, `FAULT`), its cassettes (denomination and notes left), its
cumulative **dispensed counter**, open faults and whether the safe door is open. The API:

- posts the new bank-card withdrawals to the ledger by itself (`ABM_DISPENSED`, recorded by `GAB (automatique)`);
  the counter includes code withdrawals, which are already posted and so deducted,
  so agents no longer type counter readings for a connected machine (the manual entry is refused);
- compares the cash reported in the cassettes with the ledger's `MACHINE_<ABM>` and shows any gap;
- shows a health per machine: not connected, offline (silent > `ABM_OFFLINE_SECONDS`), fault,
  out of service, low cash, OK;
- hands over head office's commands (out of service, back in service, send status) in the reply,
  and records the machine's answer and every change in a timeline and the audit journal.

**Security.** A machine has its own key, issued once at registration and stored encrypted.
Every request carries `X-ABM-Serial`, `X-ABM-Timestamp` and
`X-ABM-Signature = hex HMAC-SHA256(key, timestamp + "." + body)`. A timestamp more than two
minutes off, a replayed signature, a disabled machine or a wrong key is refused (401).

**Demo.** With `DEMO_SEED=true` three machines are connected (Plateau OK, Adjamé in fault,
Cocody low on cash) and simulated inside the API. To drive one over HTTP like real hardware,
start the API with `ABM_SIMULATOR=false` and run
`node tools/abm-sim/sim.mjs GAB-PLA-0001 demo-key-GAB-PLA-0001`; type an agent's code in that
terminal to play the customer at the machine. The built-in simulator uses waiting codes by itself
after `ABM_SIM_CUSTOMER_SECONDS`.

**Connecting real machines.** The protocol above is the platform's side. On the machine side, the
gateway reads the ATM's own data (XFS / NDC host messages, or the vendor's monitoring software
such as the bank's or switch's ATM monitoring) and translates it. Which source to use depends on
the machine vendor and the bank's switch agreement: to be confirmed before a pilot.

## How the ledger works

Each kiosk has asset accounts `CASH`, one `FLOAT_<PLATFORM>` per platform (e-money float, or for an ABM the amount the bank owes for withdrawals it paid out) and `MACHINE_<ABM>` (cash inside the machine), plus `CAPITAL`, `INCOME` and `VARIANCE` as counterparts. Every operation becomes one balanced entry:

| Operation | Postings |
| --- | --- |
| Cash-in at the machine (dépôt avec code) | MACHINE_abm +A, FLOAT_op −A |
| Cash-out at the machine (retrait avec code) | MACHINE_abm −A, FLOAT_op +A |
| Cash-in at the counter (fallback) | CASH +A, FLOAT_op −A |
| Cash-out at the counter (fallback) | CASH −A, FLOAT_op +A |
| Float purchase | FLOAT_op +A, CASH −A |
| Capital deposit / withdrawal | CASH or FLOAT_op ±A, CAPITAL ∓A |
| Commission received | FLOAT_op +A, INCOME −A |
| ABM load (chargement) | MACHINE_abm +A, CASH −A |
| ABM unload (déchargement) | CASH +A, MACHINE_abm −A |
| ABM bank-card withdrawals (compteur) | FLOAT_abm +A, MACHINE_abm −A |
| ABM replenishment by head office / CIT | MACHINE_abm +A, CAPITAL −A |
| ABM collection by head office / CIT | MACHINE_abm −A, CAPITAL +A |
| Reconciliation variance | account ±v, VARIANCE ∓v |

Operations that would take an asset account below zero are refused. Amounts are whole XOF.

## Configuration still needed before a pilot

The values in `backend/.env.example` are **placeholders**:

- `KYC_ID_REQUIRED_FROM_XOF`: the amount from which the customer's ID must be recorded. Take it from the operators' agent contracts and current BCEAO/CENTIF rules.
- `COMMISSION_GRID_JSON`: each operator's agent commission grid.
- `LOW_FLOAT_JSON`: the owner's alert thresholds (e.g. `MACHINE_ABM` for ABM cash).
- ABM: the settlement terms with the partner bank (who funds the machine, when dispensed withdrawals are reimbursed, the fee per withdrawal).

## Not built yet

- PostgreSQL implementation of `LedgerStore` (schema in `backend/db/migrations/001_init.sql`)
- SMS one-time code on first sign-in per device (second factor), device binding
- The gateway on real ABM hardware (vendor and bank switch to confirm); a simulator stands in for it.
  The machines must be deposit-capable recyclers with a "code agent" screen; that screen is the vendor's or integrator's work
- Bank-card deposits at the machine (only mobile money deposits are handled)
- Real operator adapters for `WalletGateway` (needs merchant/distributor agreements and API keys from Orange, MTN, Moov or an aggregator, and Wave)
- Hosting, backups and monitoring; **do not put real customer data in this build**
- SMS receipt parsing, bill payments and airtime via an aggregator (phase 2)
