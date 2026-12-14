# Backend (NestJS)

```bash
npm install --legacy-peer-deps   # npm 10 trips on a peer-dependency bug without the flag
cp .env.example .env
npm run start:dev                # http://localhost:3000
npm test && npm run test:e2e
```

- `src/domain/`: pure business rules (ledger postings, KYC check, commissions, reconciliation, low-float alerts), unit-tested without Nest.
- `src/store/ledger-store.ts`: persistence interface plus the in-memory implementation used for now.
- `src/kiosks/`: HTTP layer, validated with Zod schemas.
- `db/migrations/001_init.sql`: PostgreSQL schema for the production store.
