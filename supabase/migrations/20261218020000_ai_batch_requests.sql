-- AI batch requests (Adam, 2026-12-18): scheduled AI work, today the meeting
-- summaries, goes to the provider's batch service, which costs half as much
-- and answers within hours rather than at once. A run sends the request and
-- moves on; a later run picks up the answer. This table remembers what was
-- sent and, once it is back, the answer, until the job that asked takes it.
--
-- Additive: one new table under the hub's row-level security template, and
-- one new column on ai_usage that defaults to false. Nothing existing changes.
--
--   ai_batch_requests  one row per request waiting on, or answered by, the
--                      batch service. `request_key` is the asker's own name
--                      for the request (a meeting, say), unique per purpose.
--                      `context` is what the asker keeps with it so it need
--                      not fetch its inputs again (a transcript, say).
--   ai_usage.batch     true when the call went through the batch service,
--                      at half the price: so a cost report can tell them apart.

CREATE TABLE IF NOT EXISTS public.ai_batch_requests (
  hub_id        text        NOT NULL REFERENCES public.hubs(id) ON DELETE CASCADE,
  purpose       text        NOT NULL,
  request_key   text        NOT NULL,
  custom_id     text        NOT NULL,
  batch_id      text        NOT NULL,
  model         text        NOT NULL,
  status        text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  context       jsonb       NOT NULL DEFAULT '{}'::jsonb,
  result        jsonb       NULL,
  error         text        NULL,
  submitted_at  timestamptz NOT NULL DEFAULT now(),
  checked_at    timestamptz NULL,
  finished_at   timestamptz NULL,
  PRIMARY KEY (hub_id, purpose, request_key)
);

COMMENT ON TABLE public.ai_batch_requests IS
  'Scheduled AI requests sent to the provider''s batch service (half price, answered within hours), and their answers until the job that asked takes them. Operational; not exported.';

SELECT public._civic_apply_hub_policy('public.ai_batch_requests');

ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS batch boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_batch_requests TO authenticated, service_role;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.ai_batch_requests FROM anon;
  END IF;
END $$;
