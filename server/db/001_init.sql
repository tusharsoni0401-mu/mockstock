-- MockStock Phase 1 durability schema.
-- Money is integer cents (BIGINT). The ledger is the append-only source of truth;
-- snapshots bound recovery time. Phases are stored as TEXT (the engine validates
-- them; note the engine adds a non-PRD "PreTrading" phase, so an enum is avoided).
--
-- RLS is ENABLED with NO policies on every table: the backend connects as the
-- `postgres` owner (which bypasses RLS), while the Supabase `anon`/`authenticated`
-- roles — reachable via the public PostgREST API + anon key — are denied all
-- access. These tables must never be exposed to clients.

CREATE TABLE IF NOT EXISTS game_session (
  code        TEXT PRIMARY KEY,
  config      JSONB NOT NULL,
  host_token  TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'terminal')),
  created_at  BIGINT NOT NULL,                       -- engine epoch ms (GameSession.createdAt)
  inserted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ledger_event (
  session_code   TEXT NOT NULL REFERENCES game_session(code),
  seq            BIGINT NOT NULL,                    -- gap-free per session (INV-21)
  type           TEXT NOT NULL,
  ts             BIGINT NOT NULL,                    -- engine epoch ms (LedgerEvent.ts)
  round          INT NOT NULL,
  phase          TEXT NOT NULL,
  data           JSONB NOT NULL,                     -- authoritative replay payload
  participant_id TEXT,                               -- promoted convenience column
  is_financial   BOOLEAN NOT NULL DEFAULT false,
  inserted_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (session_code, seq)
);

CREATE INDEX IF NOT EXISTS idx_ledger_participant
  ON ledger_event (session_code, participant_id) WHERE participant_id IS NOT NULL;

-- Append-only enforcement (FR-3.2.4): reject any UPDATE/DELETE on the ledger.
CREATE OR REPLACE FUNCTION ledger_event_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger_event is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_immutable ON ledger_event;
CREATE TRIGGER trg_ledger_immutable
  BEFORE UPDATE OR DELETE ON ledger_event
  FOR EACH ROW EXECUTE FUNCTION ledger_event_immutable();

CREATE TABLE IF NOT EXISTS state_snapshot (
  session_code TEXT NOT NULL REFERENCES game_session(code),
  as_of_seq    BIGINT NOT NULL,                      -- = nextSeq - 1 at capture
  round        INT NOT NULL,
  phase        TEXT NOT NULL,
  state_json   JSONB NOT NULL,
  created_at   BIGINT NOT NULL,                      -- engine epoch ms
  inserted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (session_code, as_of_seq)
);

-- Deny anon/authenticated (PostgREST) access; the backend (postgres owner) bypasses RLS.
ALTER TABLE game_session   ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_event   ENABLE ROW LEVEL SECURITY;
ALTER TABLE state_snapshot ENABLE ROW LEVEL SECURITY;
