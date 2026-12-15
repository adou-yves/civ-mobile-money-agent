-- Deposits and withdrawals the customer completes at the point's ABM with an
-- agent's one-time code, so the agent never handles the notes.

ALTER TYPE operation_type ADD VALUE IF NOT EXISTS 'ABM_REPLENISH';  -- head office / cash-in-transit loads the machine
ALTER TYPE operation_type ADD VALUE IF NOT EXISTS 'ABM_COLLECT';    -- surplus notes collected from the machine
ALTER TABLE operation ADD COLUMN via_machine TEXT;  -- ABM platform code when the machine took or paid the notes
-- Operations posted by the server use readable keys (abm:<device>:<counter>, order:<id>).
ALTER TABLE operation ALTER COLUMN client_id TYPE TEXT;

CREATE TYPE abm_order_kind AS ENUM ('DEPOSIT', 'WITHDRAWAL');
CREATE TYPE abm_order_status AS ENUM
  ('WAITING', 'AT_MACHINE', 'TO_SEND', 'DONE', 'CANCELLED', 'EXPIRED', 'FAILED');

CREATE TABLE abm_order (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        UUID NOT NULL UNIQUE,
  company_id       UUID NOT NULL REFERENCES company(id),
  kiosk_id         UUID NOT NULL REFERENCES kiosk(id),
  kind             abm_order_kind NOT NULL,
  operator         TEXT NOT NULL,          -- wallet platform (ORANGE...)
  machine_platform TEXT NOT NULL,          -- ABM platform (MACHINE_<code>)
  amount           BIGINT NOT NULL CHECK (amount > 0),
  code_hash        TEXT NOT NULL,          -- HMAC of the 6-digit code, never the code
  sealed_code      TEXT NOT NULL,          -- AES-256-GCM, so the agent can show it again
  status           abm_order_status NOT NULL DEFAULT 'WAITING',
  customer         JSONB,
  operator_ref     TEXT,                   -- withdrawal: customer's transfer to the agent
  sent_ref         TEXT,                   -- deposit: agent's transfer to the customer
  cash_amount      BIGINT,
  device_id        UUID REFERENCES abm_device(id),
  message          TEXT,
  created_by       UUID NOT NULL REFERENCES app_user(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at       TIMESTAMPTZ NOT NULL,
  codes_issued     INT NOT NULL DEFAULT 1
);
-- A live code is unique at its point.
CREATE UNIQUE INDEX abm_order_live_code ON abm_order (kiosk_id, code_hash) WHERE status = 'WAITING';
CREATE INDEX abm_order_kiosk_created ON abm_order (kiosk_id, created_at DESC);
