-- Meeting summaries 0.4.0: each meeting's timed transcript, kept so residents
-- can read and search the whole meeting and jump to the exact moment (Adam,
-- 2026-12-17). Until now the job fetched the YouTube captions, handed them to
-- the AI for the summary and threw them away.
--
-- Additive: one new table under the hub's row-level security template and
-- granted to the hub's roles, like every hub table. Nothing existing changes.
--
--   meeting_transcripts  one row per meeting summary: its recording's caption
--                        lines with their start times, the same text as one
--                        string for searching across meetings, and whether
--                        the captions could be fetched at all.

CREATE TABLE IF NOT EXISTS public.meeting_transcripts (
  hub_id      text        NOT NULL REFERENCES public.hubs(id) ON DELETE CASCADE,
  process_id  text        NOT NULL,
  video_url   text        NOT NULL,
  segments    jsonb       NOT NULL DEFAULT '[]'::jsonb,
  full_text   text        NOT NULL DEFAULT '',
  status      text        NOT NULL DEFAULT 'saved' CHECK (status IN ('saved', 'unavailable')),
  problem     text        NULL,
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hub_id, process_id),
  CONSTRAINT meeting_transcripts_process_fkey FOREIGN KEY (hub_id, process_id) REFERENCES public.processes (hub_id, id) ON DELETE CASCADE
);

COMMENT ON TABLE public.meeting_transcripts IS
  'The Meeting summaries plugin''s transcripts: each summary''s recording captions with start times, for reading and searching the whole meeting. status ''unavailable'' records a failed fetch so it is retried later, not every run.';

SELECT public._civic_apply_hub_policy('public.meeting_transcripts');

-- Granted to the hub's roles here, as every hub migration does: a local or CI
-- stack gives a new table no privileges by default (20260922000000).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.meeting_transcripts TO authenticated, service_role;
  END IF;
END $$;
