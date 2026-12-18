-- Meeting summaries 0.5.0: transcripts the service had to make itself (Adam,
-- 2026-12-18). When a meeting's video has no YouTube captions, the transcript
-- service can make a transcript from the audio, at about 2 credits a minute
-- (a 3-hour meeting, about 360). Until now the job asked for that without
-- meaning to and never collected the answer, so it paid and threw it away,
-- every day. Now it asks only after a meeting has waited two days for
-- captions, within the hub's monthly budget, and keeps what comes back.
--
-- Additive: one new table under the hub's row-level security template and
-- granted to the hub's roles, like every hub table. Nothing existing changes.
--
--   meeting_transcript_requests  one row per recording the service was asked
--                                to transcribe: its job while it works, the
--                                transcript once done, and what it cost, so
--                                the month's spending can be counted.

CREATE TABLE IF NOT EXISTS public.meeting_transcript_requests (
  hub_id        text        NOT NULL REFERENCES public.hubs(id) ON DELETE CASCADE,
  video_url     text        NOT NULL,
  status        text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  job_id        text        NULL,
  credits       integer     NOT NULL DEFAULT 0,
  attempts      integer     NOT NULL DEFAULT 1,
  segments      jsonb       NOT NULL DEFAULT '[]'::jsonb,
  error         text        NULL,
  requested_at  timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz NULL,
  PRIMARY KEY (hub_id, video_url)
);

COMMENT ON TABLE public.meeting_transcript_requests IS
  'The Meeting summaries plugin''s requests for a transcript the service makes from a recording''s audio (no YouTube captions): the job, the transcript once done, and the credits it cost, for the hub''s monthly budget.';

SELECT public._civic_apply_hub_policy('public.meeting_transcript_requests');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.meeting_transcript_requests TO authenticated, service_role;
  END IF;
END $$;
