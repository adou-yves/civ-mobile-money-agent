-- Two levels only (head office ADMIN, AGENT), platforms configured per company
-- (mobile money wallets and ABMs), editable points of sale, sessions, lockout, audit trail.

-- Platforms become rows instead of a fixed enum.
CREATE TYPE platform_kind AS ENUM ('MOBILE_MONEY', 'ABM');
CREATE TABLE platform (
  company_id UUID NOT NULL REFERENCES company(id),
  code       TEXT NOT NULL CHECK (code ~ '^[A-Z0-9]{2,12}$'),
  name       TEXT NOT NULL,
  color      TEXT NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  kind       platform_kind NOT NULL,
  active     BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY (company_id, code)
);
ALTER TABLE operation ALTER COLUMN operator TYPE TEXT USING operator::TEXT;
DROP TYPE operator;
ALTER TYPE operation_type ADD VALUE 'ABM_LOAD';
ALTER TYPE operation_type ADD VALUE 'ABM_UNLOAD';
ALTER TYPE operation_type ADD VALUE 'ABM_DISPENSED';
-- Ledger accounts now include MACHINE_<ABM> (cash inside a machine).

-- Points of sale can be closed (history is kept).
ALTER TABLE kiosk ADD COLUMN active BOOLEAN NOT NULL DEFAULT true;

-- Drop the regional supervisor level.
UPDATE app_user SET role = 'ADMIN' WHERE role = 'SUPERVISOR';
ALTER TABLE app_user DROP COLUMN regions;
ALTER TYPE user_role RENAME TO user_role_old;
CREATE TYPE user_role AS ENUM ('ADMIN', 'AGENT');
ALTER TABLE app_user ALTER COLUMN role TYPE user_role USING role::TEXT::user_role;
DROP TYPE user_role_old;

-- PIN policy and lockout.
ALTER TABLE app_user
  ADD COLUMN must_change_pin BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN failed_attempts INT NOT NULL DEFAULT 0,
  ADD COLUMN locked_until    TIMESTAMPTZ;

-- Server-side sessions: revocable, with idle timeout.
CREATE TABLE session (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES app_user(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at   TIMESTAMPTZ,
  ip           INET,
  user_agent   TEXT
);
CREATE INDEX session_user ON session (user_id) WHERE revoked_at IS NULL;

-- Append-only audit trail (no UPDATE or DELETE granted to the API role).
CREATE TABLE audit_log (
  id         BIGSERIAL PRIMARY KEY,
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  company_id UUID NOT NULL REFERENCES company(id),
  user_id    UUID REFERENCES app_user(id),
  action     TEXT NOT NULL,
  target     TEXT,
  ip         INET,
  details    JSONB
);
CREATE INDEX audit_company_at ON audit_log (company_id, at);
REVOKE UPDATE, DELETE ON audit_log FROM PUBLIC;
