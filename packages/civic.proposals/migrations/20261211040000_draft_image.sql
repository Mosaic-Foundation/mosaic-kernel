-- Proposals 0.5.0: a featured image chosen while the proposal is written
-- (Adam, 2026-12-11). Additive: two nullable columns on the drafts table;
-- every existing draft reads as having no image. A published proposal keeps
-- its image on its process row's state, as it has since 0.4.0, so the
-- proposals table is unchanged.
--
--   proposal_drafts.image_url  the upload the hub's route stored for this type
--   proposal_drafts.image_alt  what it shows, for people who can't see it

ALTER TABLE public.proposal_drafts ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE public.proposal_drafts ADD COLUMN IF NOT EXISTS image_alt text;
