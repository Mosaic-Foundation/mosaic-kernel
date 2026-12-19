-- Roundup (features/roundup, 2026-12-18): a regular public page of what's
-- happening on a hub, with text ready to paste into Facebook groups and other
-- places. Additive: two new tables. No row is changed, no function is added.
--
--   roundup_issues   each roundup a hub made: its period, the items it
--                    listed (closing soon, new, results), and which places an
--                    admin ticked off as shared. Public through the feature's
--                    own routes; the id is the hub's local date (2026-12-18).
--   roundup_marks    per hub, the local day the job last looked, so a day
--                    with nothing to say is looked at once, not every hour.
--
-- Never raises 40001.

CREATE TABLE IF NOT EXISTS roundup_issues (
  hub_id        text NOT NULL REFERENCES hubs(id) ON DELETE CASCADE,
  id            text NOT NULL,
  period_from   timestamptz NOT NULL,
  period_to     timestamptz NOT NULL,
  published_at  timestamptz NOT NULL DEFAULT now(),
  sections      jsonb NOT NULL,
  shared        jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (hub_id, id)
);
COMMENT ON TABLE roundup_issues IS
  'Each roundup a hub made: its period, what it listed (closing soon, new, results) and which places an admin ticked off as shared.';
CREATE INDEX IF NOT EXISTS roundup_issues_hub_published ON roundup_issues (hub_id, published_at DESC);

CREATE TABLE IF NOT EXISTS roundup_marks (
  hub_id       text PRIMARY KEY REFERENCES hubs(id) ON DELETE CASCADE,
  checked_day  text NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE roundup_marks IS
  'Per hub, the local day (YYYY-MM-DD) the roundup job last looked, so it looks once a day.';

SELECT public._civic_apply_hub_policy('public.roundup_issues');
SELECT public._civic_apply_hub_policy('public.roundup_marks');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON roundup_issues, roundup_marks TO authenticated, service_role;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON roundup_issues, roundup_marks FROM anon;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
