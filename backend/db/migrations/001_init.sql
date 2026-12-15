-- PostgreSQL schema for the production LedgerStore (not yet wired: the scaffold
-- runs on the in-memory store). Amounts are BIGINT XOF; XOF has no minor unit.

CREATE TYPE operator AS ENUM ('ORANGE', 'MTN', 'MOOV', 'WAVE');
CREATE TYPE operation_type AS ENUM (
  'CASH_IN', 'CASH_OUT', 'FLOAT_PURCHASE',
  'CAPITAL_DEPOSIT', 'CAPITAL_WITHDRAWAL', 'COMMISSION_RECEIVED'
);

CREATE TABLE kiosk (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    TEXT NOT NULL,
  name        TEXT NOT NULL,
  commune     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE operation (
  kiosk_id            UUID NOT NULL REFERENCES kiosk(id),
  client_id           UUID NOT NULL,           -- generated on the device; idempotency key
  type                operation_type NOT NULL,
  amount              BIGINT NOT NULL CHECK (amount > 0),
  operator            operator,
  operator_ref        TEXT,
  customer_phone      TEXT,
  customer_id_type    TEXT,
  customer_id_number  TEXT,                    -- encrypt at rest (pgcrypto or app-level)
  kyc_required        BOOLEAN NOT NULL DEFAULT false,
  commission_estimate BIGINT NOT NULL DEFAULT 0,
  occurred_at         TIMESTAMPTZ NOT NULL,
  recorded_by         TEXT NOT NULL,
  received_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (kiosk_id, client_id)
);
CREATE UNIQUE INDEX operation_operator_ref ON operation (kiosk_id, operator_ref) WHERE operator_ref IS NOT NULL;
CREATE INDEX operation_day ON operation (kiosk_id, occurred_at);

-- Append-only double-entry ledger. Never UPDATE or DELETE rows; correct with new entries.
CREATE TABLE ledger_entry (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kiosk_id            UUID NOT NULL REFERENCES kiosk(id),
  operation_client_id UUID,
  memo                TEXT NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE posting (
  entry_id  UUID NOT NULL REFERENCES ledger_entry(id),
  account   TEXT NOT NULL,   -- CASH, FLOAT_<OPERATOR>, CAPITAL, INCOME, VARIANCE
  amount    BIGINT NOT NULL,
  PRIMARY KEY (entry_id, account)
);

-- Balances per kiosk and account.
CREATE VIEW account_balance AS
  SELECT e.kiosk_id, p.account, SUM(p.amount) AS balance
  FROM posting p JOIN ledger_entry e ON e.id = p.entry_id
  GROUP BY e.kiosk_id, p.account;

-- Each entry must balance; enforced at commit.
CREATE FUNCTION check_entry_balanced() RETURNS trigger AS $$
BEGIN
  IF (SELECT COALESCE(SUM(amount), 0) FROM posting WHERE entry_id = NEW.entry_id) <> 0 THEN
    RAISE EXCEPTION 'ledger entry % is unbalanced', NEW.entry_id;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER posting_balanced
  AFTER INSERT ON posting DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_entry_balanced();
