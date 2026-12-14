-- Company, staff and inter-point transfers (multi-point network).

CREATE TABLE company (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE kiosk DROP COLUMN owner_id;
ALTER TABLE kiosk ADD COLUMN company_id UUID NOT NULL REFERENCES company(id);
ALTER TABLE kiosk ADD COLUMN code TEXT NOT NULL;
ALTER TABLE kiosk ADD COLUMN region TEXT NOT NULL;
ALTER TABLE kiosk ALTER COLUMN commune SET NOT NULL;
CREATE UNIQUE INDEX kiosk_code ON kiosk (company_id, code);

CREATE TYPE user_role AS ENUM ('ADMIN', 'SUPERVISOR', 'AGENT');

CREATE TABLE app_user (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES company(id),
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL UNIQUE,
  pin_hash   TEXT NOT NULL,
  role       user_role NOT NULL,
  regions    TEXT[] NOT NULL DEFAULT '{}',   -- SUPERVISOR scope
  active     BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_kiosk (                    -- AGENT assignments
  user_id  UUID NOT NULL REFERENCES app_user(id),
  kiosk_id UUID NOT NULL REFERENCES kiosk(id),
  PRIMARY KEY (user_id, kiosk_id)
);

CREATE TABLE transfer (
  company_id    UUID NOT NULL REFERENCES company(id),
  client_id     UUID NOT NULL,
  from_kiosk_id UUID NOT NULL REFERENCES kiosk(id),
  to_kiosk_id   UUID NOT NULL REFERENCES kiosk(id),
  account       TEXT NOT NULL,
  amount        BIGINT NOT NULL CHECK (amount > 0),
  requested_by  UUID NOT NULL REFERENCES app_user(id),
  note          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, client_id),
  CHECK (from_kiosk_id <> to_kiosk_id)
);
