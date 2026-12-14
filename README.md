# Kiosque Mobile Money (Côte d'Ivoire)

Back office for a company that runs a network of points of sale in Côte d'Ivoire (Abidjan for now; other regions can be added), each serving mobile money (Orange Money, MTN MoMo, Moov Money, Wave) and, where installed, an ABM (Automated Banking Machine, GAB) that the company services: it loads the cash and the bank settles the withdrawals paid out. Agents record each deposit, withdrawal and ABM movement, see their cash drawer, floats and ABM cash, and close the day. Head office follows every point live, gets low-balance alerts, moves cash or float between points, edits or closes points, configures platforms and manages staff.

Two levels only:

| Role | Sees | Can |
| --- | --- | --- |
| Siège (head office, `ADMIN`) | All points | Everything: open, edit and close points; add or switch off platforms (incl. ABM); staff and PINs; transfers; capital; security journal |
| Agent | Their own open point | Record operations, see today's activity, end-of-day close, change own PIN |

![Head office dashboard](docs/screenshots/10-dashboard.png)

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

With `DEMO_SEED=true` (set in `.env.example`) the API starts with a fictional company of five points in Abidjan (Plateau, Adjamé, Yopougon, Cocody, Treichville), ABMs serviced by the company at Plateau, Adjamé and Cocody, and a day of activity. Every demo user's PIN is `582417`:

| Phone | User |
| --- | --- |
| 0700000001 | Siège (head office) |
| 0700000101 to 0700000105 | Agents, one per point |

Tests: `npm test && npm run test:e2e` in `backend/`, `flutter test` in `app/`.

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
| GET | `/health` | Liveness |

## How the ledger works

Each kiosk has asset accounts `CASH`, one `FLOAT_<PLATFORM>` per platform (e-money float, or for an ABM the amount the bank owes for withdrawals it paid out) and `MACHINE_<ABM>` (cash inside the machine), plus `CAPITAL`, `INCOME` and `VARIANCE` as counterparts. Every operation becomes one balanced entry:

| Operation | Postings |
| --- | --- |
| Cash-in (dépôt) | CASH +A, FLOAT_op −A |
| Cash-out (retrait) | CASH −A, FLOAT_op +A |
| Float purchase | FLOAT_op +A, CASH −A |
| Capital deposit / withdrawal | CASH or FLOAT_op ±A, CAPITAL ∓A |
| Commission received | FLOAT_op +A, INCOME −A |
| ABM load (chargement) | MACHINE_abm +A, CASH −A |
| ABM unload (déchargement) | CASH +A, MACHINE_abm −A |
| ABM withdrawals dispensed (relevé du compteur) | FLOAT_abm +A, MACHINE_abm −A |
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
- Import of the ABM journal or switch data instead of manual counter readings
- Hosting, backups and monitoring; **do not put real customer data in this build**
- SMS receipt parsing, bill payments and airtime via an aggregator (phase 2)
