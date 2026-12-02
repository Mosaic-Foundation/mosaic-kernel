-- A record of every call to the operator API (security audit 2026-11-14, H1
-- fix 1; Floyd launch gates, Adam 2026-12-02).
--
-- The operator token (CIVIC_OPERATOR_TOKEN) opens every hub. Until now the
-- only record of its use was the console's own audit log, written by the
-- caller: someone calling the hub directly with a leaked token left no trace
-- but raw Vercel logs. The hub now writes one row here for every call that
-- presented the right token, before it answers (src/operator/router.ts,
-- src/db/operatorCalls.ts): the method, the hub it named, the actor the
-- caller claimed, the caller's address, the outcome and how long it took.
--
-- Platform data: one deployment's operator API serves every hub, so no hub
-- owns a row (the column is target_hub, not hub_id, so it is not hub data in
-- the export or the tenancy checks). Deny-all RLS, no policy.
--
-- Append-only: the service role may read and add rows, never change or
-- remove them, and a trigger refuses UPDATE and DELETE for everyone else as
-- well. A later cleanup that trims old rows would drop the trigger in its
-- own migration first.
--
-- Additive: a new table, its trigger and grants. Nothing existing changes.

CREATE TABLE IF NOT EXISTS operator_calls (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at           timestamptz NOT NULL DEFAULT now(),
  method       text        NOT NULL,
  target_hub   text,
  actor        text,
  detail       jsonb,
  outcome      text        NOT NULL,
  status       integer     NOT NULL,
  ip           text,
  duration_ms  integer     NOT NULL DEFAULT 0,

  CONSTRAINT operator_calls_outcome_chk CHECK (outcome IN ('ok', 'refused', 'failed', 'not_found')),
  CONSTRAINT operator_calls_method_len_chk CHECK (char_length(method) <= 80),
  CONSTRAINT operator_calls_duration_chk CHECK (duration_ms >= 0)
);

CREATE INDEX IF NOT EXISTS operator_calls_at_idx ON operator_calls (at DESC);
CREATE INDEX IF NOT EXISTS operator_calls_target_hub_at_idx ON operator_calls (target_hub, at DESC);

COMMENT ON TABLE operator_calls IS
  'Every call to the operator API that presented the operator token (security audit H1). Platform data, append-only: service role SELECT and INSERT only (src/db/operatorCalls.ts).';
COMMENT ON COLUMN operator_calls.target_hub IS
  'The hub the call named (its first argument), or the hub a create made; null for calls about no one hub.';
COMMENT ON COLUMN operator_calls.actor IS
  'Who the caller said it was acting for (an actor/by/updatedBy argument). Claimed, not proved.';
COMMENT ON COLUMN operator_calls.detail IS
  'A few arguments worth keeping, by method: the address a sign-in link was made for, the admins set, the catalog row. Never the whole call.';
COMMENT ON COLUMN operator_calls.outcome IS
  'ok; refused (the hub said no, status under 500); failed (an error); not_found (no such method).';
COMMENT ON COLUMN operator_calls.ip IS
  'The caller''s address as Vercel saw it (x-forwarded-for''s first hop).';

-- prevent_modification() is the events table's (20260416000000).
DROP TRIGGER IF EXISTS operator_calls_append_only ON operator_calls;
CREATE TRIGGER operator_calls_append_only
  BEFORE UPDATE OR DELETE ON operator_calls
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

ALTER TABLE operator_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE operator_calls FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON operator_calls FROM authenticated;
    REVOKE ALL ON operator_calls FROM service_role;
    GRANT SELECT, INSERT ON operator_calls TO service_role;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON operator_calls FROM anon;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
