-- Following (Adam, Dec 24 2026): people follow a proposal, project, vote or
-- conversation, and what's new on the things they follow comes to them in one
-- place (the digest's "Things you follow" now; a bell in the hub later).
--
-- Following is mostly automatic and is worked out from the event log: you
-- follow what you made, supported, joined or commented on. This table keeps
-- only the choices people make by hand: Follow on something they never took
-- part in (following = true), or Unfollow on something they did (false), which
-- stays put however much more they take part. Additive: one new table.

CREATE TABLE IF NOT EXISTS follow_choices (
  hub_id      text NOT NULL REFERENCES hubs(id) ON DELETE CASCADE,
  user_id     text NOT NULL,
  target_id   text NOT NULL,
  following   boolean NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hub_id, user_id, target_id)
);
COMMENT ON TABLE follow_choices IS
  'A person''s own Follow or Unfollow on one item. Automatic following (what they made, supported or commented on) comes from the events, not from here.';
CREATE INDEX IF NOT EXISTS follow_choices_hub_target ON follow_choices (hub_id, target_id);

SELECT public._civic_apply_hub_policy('public.follow_choices');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON follow_choices TO authenticated, service_role;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON follow_choices FROM anon;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
