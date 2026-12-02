// POST /admin/news-sync/test-feed (admins; the hub's /admin router checks it):
// the Plugins panel's "Test feed", and the check it runs when a feed's address
// is left (2026-12-01). Finds the feed from the address the admin gave
// (./sync/discover.ts), reads it through the connector and says what it found.
// It reads only: nothing is copied in, no model is called, nothing is saved
// (the panel puts the feed it found into the form, which Save stores). Every
// fetch is the hub's guarded `web` adapter: http(s) only, no internal
// address, a timeout and a size cap.
//
// Body: { connector, address }. Answers 200 { feed_url, count, newest } or
// 400 { error } in words an admin can act on.

import { ValidationError, route } from "@civic-social/plugin-sdk";
import { readFeed } from "./job.js";
import { NEWS_CONNECTORS } from "./sync/index.js";

export const handleTestFeed = route(async (req, res) => {
  const body = (req.body ?? {}) as { connector?: unknown; address?: unknown };
  const connector = typeof body.connector === "string" ? body.connector.trim() : "";
  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (!connector || !Object.prototype.hasOwnProperty.call(NEWS_CONNECTORS, connector)) {
    throw new ValidationError("Choose the kind of feed first.");
  }
  if (!address) throw new ValidationError("Add the feed's address first.");
  if (address.length > 500) throw new ValidationError("That address is too long.");

  const found = await readFeed({ connector, source_url: address });
  if (!found.ok) {
    res.status(400).json({ error: found.error, code: "not_a_feed" });
    return;
  }
  const newest = [...found.entries].sort((a, b) => (b.pub_date_iso ?? "").localeCompare(a.pub_date_iso ?? ""))[0];
  res.json({
    feed_url: found.feedUrl,
    count: found.entries.length,
    newest: newest ? { title: newest.title, published_at: newest.pub_date_iso } : null,
  });
});
