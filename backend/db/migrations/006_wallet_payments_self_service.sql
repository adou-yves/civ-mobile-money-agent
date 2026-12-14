-- E-money collected and paid out through the operators, and self-service at the ABM.

ALTER TYPE abm_order_status ADD VALUE IF NOT EXISTS 'AWAITING_PAYMENT' BEFORE 'WAITING';
CREATE TYPE abm_order_channel AS ENUM ('AGENT', 'SELF');
CREATE TYPE wallet_pay_method AS ENUM ('PROMPT', 'OTP', 'QR');

ALTER TABLE abm_order
  ADD COLUMN channel abm_order_channel NOT NULL DEFAULT 'AGENT',
  -- Self-service orders are started by the machine, not a person: device:<serial>.
  ALTER COLUMN created_by TYPE TEXT,
  DROP CONSTRAINT IF EXISTS abm_order_created_by_fkey,
  ALTER COLUMN client_id TYPE TEXT,
  -- Self-service orders have no code.
  ALTER COLUMN code_hash DROP NOT NULL,
  ALTER COLUMN sealed_code DROP NOT NULL;

-- Withdrawal paid through the operator: what was asked of the customer and the answer.
CREATE TABLE wallet_collection (
  id            TEXT PRIMARY KEY,           -- the operator's or aggregator's id
  order_id      UUID NOT NULL REFERENCES abm_order(id),
  operator      TEXT NOT NULL,
  msisdn        TEXT NOT NULL,
  amount        BIGINT NOT NULL CHECK (amount > 0),
  method        wallet_pay_method NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('PENDING', 'SUCCEEDED', 'FAILED')),
  qr_payload    TEXT,
  reference     TEXT,                        -- operator's transaction reference once paid
  failure       TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX wallet_collection_order ON wallet_collection (order_id);

-- Deposit: e-money sent to the customer's wallet. The order id is the
-- idempotency key, so a retried transfer is never sent twice.
CREATE TABLE wallet_payout (
  order_id      UUID PRIMARY KEY REFERENCES abm_order(id),
  operator      TEXT NOT NULL,
  msisdn        TEXT NOT NULL,
  amount        BIGINT NOT NULL CHECK (amount > 0),
  status        TEXT NOT NULL CHECK (status IN ('SUCCEEDED', 'FAILED')),
  reference     TEXT,
  failure       TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
