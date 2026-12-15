-- ABM link: machines connected through their gateway, their commands and timeline.

CREATE TABLE abm_device (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    UUID NOT NULL REFERENCES company(id),
  kiosk_id      UUID NOT NULL REFERENCES kiosk(id),
  platform_code TEXT NOT NULL,
  serial        TEXT NOT NULL UNIQUE CHECK (serial ~ '^[A-Za-z0-9-]{4,40}$'),
  model         TEXT NOT NULL,
  sealed_key    TEXT NOT NULL,           -- AES-256-GCM, never stored in clear
  enabled       BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ,
  report        JSONB,                   -- state, cassettes, counter, faults, door
  last_counter  BIGINT,
  FOREIGN KEY (company_id, platform_code) REFERENCES platform(company_id, code)
);

CREATE TYPE abm_command_type AS ENUM ('OUT_OF_SERVICE', 'IN_SERVICE', 'SEND_STATUS');
CREATE TYPE abm_command_status AS ENUM ('PENDING', 'SENT', 'DONE', 'FAILED');
CREATE TABLE abm_command (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id   UUID NOT NULL REFERENCES abm_device(id),
  type        abm_command_type NOT NULL,
  status      abm_command_status NOT NULL DEFAULT 'PENDING',
  issued_by   UUID NOT NULL REFERENCES app_user(id),
  issued_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_at TIMESTAMPTZ,
  message     TEXT
);
CREATE INDEX abm_command_pending ON abm_command (device_id) WHERE status = 'PENDING';

CREATE TABLE abm_event (
  device_id UUID NOT NULL REFERENCES abm_device(id),
  at        TIMESTAMPTZ NOT NULL,
  kind      TEXT NOT NULL,
  amount    BIGINT
);
CREATE INDEX abm_event_device_at ON abm_event (device_id, at DESC);
