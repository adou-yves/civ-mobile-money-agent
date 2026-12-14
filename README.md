# Kiosque Mobile Money (Côte d'Ivoire)

Back office for mobile money agent points (kiosks) that serve several operators at once: Orange Money, MTN MoMo, Moov Money and Wave. Agents record each cash-in and cash-out, see their cash drawer and float per operator, close the day with a reconciliation, and track commissions. Owners follow several kiosks.

The app **records** operations; it does not execute them. Cash-in and cash-out still happen on each operator's own agent app or USSD. This keeps the product outside BCEAO payment-service licensing for the MVP. See [docs/PLAN.md](docs/PLAN.md) for the product plan and regulatory notes.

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

# Create a kiosk and note its id
curl -s -X POST localhost:3000/v1/kiosks -H 'content-type: application/json' \
  -d '{"name":"Kiosque Adjamé 1","ownerId":"owner-1"}'

# Agent app (Android emulator reaches the host at 10.0.2.2)
cd ../app
flutter run --dart-define=API_URL=http://10.0.2.2:3000 --dart-define=KIOSK_ID=<kiosk id>
```

Tests: `npm test && npm run test:e2e` in `backend/`, `flutter test` in `app/`.

## API (v1)

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/v1/kiosks` | Create a kiosk |
| GET | `/v1/kiosks?ownerId=` | List kiosks |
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
- Sign-in (phone + OTP), roles, and per-kiosk authorization; **the API is open, do not deploy it**
- Owner dashboard screens (multi-kiosk) in the Flutter web build
- SMS receipt parsing, bill payments and airtime via an aggregator (phase 2)
