-- Replies to comments (Adam, Dec 24 2026: a Floyd member could not answer a
-- specific comment on the skatepark proposal).
--
--   reply_to — the id of the comment this one answers, or NULL for a comment
--              on the item itself. Replies are one level deep: reply_to
--              always names a top-level comment (the server moves a reply
--              to a reply up to its top-level comment). Every existing row
--              stays NULL, so today's comments become the top level as is.
ALTER TABLE community_inputs ADD COLUMN IF NOT EXISTS reply_to TEXT;

-- The digest finds the authors of the comments people replied to, by id.
CREATE INDEX IF NOT EXISTS community_inputs_reply_to_idx
  ON community_inputs (hub_id, reply_to) WHERE reply_to IS NOT NULL;
