# Kiosque Mobile Money (Côte d'Ivoire)

Back office for a company that runs a network of mobile money points of sale across Côte d'Ivoire, each serving Orange Money, MTN MoMo, Moov Money and Wave. Agents record each deposit and withdrawal, see their cash drawer and float per operator, and close the day. Regional supervisors and head office follow every point live, get low-float alerts, move float between points and manage staff.

| Role | Sees | Can |
| --- | --- | --- |
| Administrateur (head office) | All points | Everything: open points, manage staff, transfers, capital |
| Superviseur | Points in their regions | Dashboard, transfers between their points, capital |
| Agent | Their own point | Record operations, see today's activity, end-of-day close |

![Head office dashboard](docs/screenshots/10-dashboard.png)

The app **records** operations; it does not execute them. Cash-in and cash-out still happen on each operator's own agent app or USSD. This keeps the product outside BCEAO payment-service licensing for the MVP. See [docs/PLAN.md](docs/PLAN.md) for the product plan and regulatory notes, and [docs/screenshots](docs/screenshots) for every screen.

| Folder | What | Stack |
| --- | --- | --- |
| [`backend/`](backend) | REST API: kiosks, double-entry ledger, operations, offline sync, reconciliation, daily report | NestJS 12, TypeScript, Zod, Vitest |
| [`app/`](app) | Agent app (Android first; also builds for iOS and web) | Flutter 3.50, offline queue |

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

With `DEMO_SEED=true` (set in `.env.example`) the API starts with a fictional company of five points (Plateau, Adjamé, Yopougon, Bouaké, San-Pédro) and a day of activity. Every demo user's PIN is `1234`:

| Phone | User |
| --- | --- |
| 0700000001 | Administrateur (head office) |
| 0700000002 | Superviseur Abidjan |
| 0700000101 to 0700000105 | Agents, one per point |

Tests: `npm test && npm run test:e2e` in `backend/`, `flutter test` in `app/`.

## API (v1)

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/v1/auth/login` | Phone + PIN sign-in, returns a session token |
| GET | `/v1/me` | Signed-in user, company and visible points |
| POST | `/v1/kiosks` | Open a point of sale (admin) |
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

Each kiosk has asset accounts `CASH` and `FLOAT_ORANGE`, `FLOAT_MTN`, `FLOAT_MOOV`, `FLOAT_WAVE`, plus `CAPITAL`, `INCOME` and `VARIANCE` as counterparts. Every operation becomes one balanced entry:

| Operation | Postings |
| --- | --- |
| Cash-in (dépôt) | CASH +A, FLOAT_op −A |
| Cash-out (retrait) | CASH −A, FLOAT_op +A |
| Float purchase | FLOAT_op +A, CASH −A |
| Capital deposit / withdrawal | CASH or FLOAT_op ±A, CAPITAL ∓A |
| Commission received | FLOAT_op +A, INCOME −A |
| Reconciliation variance | account ±v, VARIANCE ∓v |

Operations that would take an asset account below zero are refused. Amounts are whole XOF.

## Configuration still needed before a pilot

The values in `backend/.env.example` are **placeholders**:

- `KYC_ID_REQUIRED_FROM_XOF`: the amount from which the customer's ID must be recorded. Take it from the operators' agent contracts and current BCEAO/CENTIF rules.
- `COMMISSION_GRID_JSON`: each operator's agent commission grid.
- `LOW_FLOAT_JSON`: the owner's alert thresholds.

## Not built yet

- PostgreSQL implementation of `LedgerStore` (schema in `backend/db/migrations/001_init.sql`)
- SMS one-time code on first sign-in per device and lockout after failed PINs
- Hosting, backups and monitoring; **do not put real customer data in this build**
- SMS receipt parsing, bill payments and airtime via an aggregator (phase 2)
