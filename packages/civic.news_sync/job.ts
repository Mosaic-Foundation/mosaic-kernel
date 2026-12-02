// The "news_sync" job (this package's manifest): discovers new posts from a
// hub's own news feeds and creates one News item (civic.news) per new entry.
//
// Runs once per active hub, inside that hub's scope (src/jobs/runJob.ts). For
// a hub that has configured it, discovers posts through each feed's own
// connector, filters out past-dated events, dedupes against already-ingested
// rows, and publishes each new entry as a News item (no admin review).
// Per-entry failures are isolated: one bad post does not abort the run, and
// one hub's broken feed does not stop the next hub's. Returns a JobOutcome:
// 200 with the counts (or a skip reason), 500 with an error when no feed could
// run (every one invalid or unreadable) or the run throws.
//
// A hub may have several feeds (2026-12-01, ./feeds.ts). Each is read in turn
// with the per-run cap applied to it alone, and one feed that cannot be read
// or is set up wrongly does not stop the others: the run reports it, by its
// number, and carries on. Duplicates are skipped by the original's permalink
// across every feed.
//
// A News item's published event carries the original's permalink as its
// action_url: the feed-card click goes straight to the source's site, not the
// hub's /news/:id page. There are no thumbnails (document scans are
// unreadable); the body comes from the feed's description when present,
// otherwise a strict Claude paraphrase of the title, otherwise empty.
//
// Each item's source also carries the feed it came from and that feed's
// "From" label and pill as they were when it was copied in (./state.ts).
// Nothing marks it urgent; an admin can pin it like any item.
//
// News Sync is its own plugin since 2026-11-18: it needs nothing else
// switched on, and Announcements needs nothing of it. Everything it reads of
// the hub comes through the plugin SDK and the adapters it was granted.

import { hubContext, processesOf, settingsOf, type AiSingleTurnInput, type JobOutcome, type JobRunner } from "@civic-social/plugin-sdk";
import {
  findFeed,
  isFutureOrUndated,
  newsConnectorFor,
  paraphraseTitle,
  resolveNewsSyncConfig,
  type FoundFeed,
  type NewsEntry,
  type NewsFeedResolution,
} from "./sync/index.js";
import { newsSyncHost } from "./host.js";
import { emitNewsPublished } from "./events.js";
import { newsFromLabel, newsPillLabel } from "./state.js";
import type { NewsSource } from "./models.js";
import type { ParaphrasePlace } from "./sync/paraphrase.js";

const ai = () => newsSyncHost.get().adapter("ai");
/** The news sync's model calls, through the ai adapter's gate, as a job. */
const callClaude = (input: AiSingleTurnInput) => ai().complete("job.news_sync", input);
/** The feed and the page it is found from, through the hub's guarded fetchers (the grant's `web`). */
const web = () => newsSyncHost.get().adapter("web");
export const feedFetchers = {
  fetchFeed: (url: string) => web().fetchXml(url),
  fetchPage: (url: string) => web().fetchHtml(url),
};

/**
 * A feed's posts: from the feed its test found, else (never tested, or that
 * address stopped working) found again from the address the admin gave
 * (./sync/discover.ts). Reads only. Shared with the panel's Test feed
 * (./testFeed.ts).
 */
export async function readFeed(feed: { connector: string; source_url: string; feed_url?: string }): Promise<FoundFeed> {
  const connector = newsConnectorFor(feed.connector);
  if (!connector) return { ok: false, error: `Unknown kind of feed "${feed.connector}".` };
  const saved = feed.feed_url?.trim();
  if (saved && saved !== feed.source_url) {
    const found = await findFeed(saved, connector, feedFetchers);
    if (found.ok) return found;
  }
  return findFeed(feed.source_url, connector, feedFetchers);
}
const ownProcesses = () => processesOf("civic.news");

/**
 * Every original's permalink this hub has copied in, whatever the item's
 * status: an archived one stays archived rather than coming back on the next
 * run. Posts synced before News items had their own type were relabelled News
 * by the migration 20261118180000, so its own type is all there is to read.
 */
async function syncedShareUrls(): Promise<Set<string>> {
  const [live, archived] = await Promise.all([ownProcesses().list(), ownProcesses().list({ archived: true })]);
  const urls = new Set<string>();
  for (const p of [...live, ...archived]) {
    const url = (p.state as { source?: { share_url?: unknown } }).source?.share_url;
    if (typeof url === "string" && url) urls.add(url);
  }
  return urls;
}

const CRON_ACTOR = "system:news-sync-cron";

function modelName(): string {
  return ai().defaultModel();
}

function todayIsoLocal(): string {
  // Server-local YYYY-MM-DD. Vercel runs in UTC; for a US jurisdiction
  // this can drift by ±1 day at the day boundary but doesn't materially
  // affect the filter.
  return new Date().toISOString().slice(0, 10);
}

/** What one feed's part of a run did; `error` when it could not run at all. */
export interface NewsFeedReport {
  /** Its id (./feeds.ts). */
  feed: string;
  /** Its place in the hub's list: "Feed 2". */
  number: number;
  /** The "From" label its posts were copied in with. */
  from: string;
  /** The feed it read (found from the address the admin gave). */
  feed_url?: string;
  discovered: number;
  created: number;
  skipped_existing: number;
  failed: number;
  error?: string;
}

/**
 * One feed's part of the run. `existing` is every permalink the hub has, and
 * gains each one this feed copies in, so a post two feeds both list is copied
 * once. Throws when the feed cannot be read.
 */
async function runFeed(
  r: Extract<NewsFeedResolution, { status: "ready" }>,
  ctx: { cap: number; today: string; existing: Set<string>; names: ParaphrasePlace },
  report: NewsFeedReport,
): Promise<void> {
  const { cfg, feed } = r;
  // Read once per feed: every item it saves carries the same two.
  const fromLabel = report.from;
  const pill = newsPillLabel(feed.pill_label);

  console.log(
    `[news-sync] feed ${r.number} (${feed.id}) started connector=${cfg.connector} source=${cfg.source_url} today=${ctx.today}`,
  );

  const found = await readFeed(feed);
  if (!found.ok) throw new Error(found.error);
  report.feed_url = found.feedUrl;
  // Past-dated events are left out; the connector does not decide that.
  const entries: NewsEntry[] = found.entries.filter((e) => isFutureOrUndated(e, ctx.today));
  report.discovered = entries.length;
  console.log(
    `[news-sync] feed ${r.number} processing — discovered=${entries.length} existing=${ctx.existing.size} per_run_cap=${ctx.cap}`,
  );

  for (const entry of entries) {
    if (report.created >= ctx.cap) {
      console.log(`[news-sync] feed ${r.number} cap reached (${ctx.cap}); remaining new entries deferred to next run`);
      break;
    }
    if (ctx.existing.has(entry.share_url)) {
      report.skipped_existing += 1;
      continue;
    }

    const entryStart = Date.now();
    try {
      const source: NewsSource = {
        origin: "news-sync",
        connector: cfg.connector,
        share_url: entry.share_url,
        ingested_at: new Date().toISOString(),
        feed: feed.id,
        label: fromLabel,
        pill,
      };

      // When the feed's description is empty (~75% of Wix posts),
      // ask Claude for a strict paraphrase of the title (and event
      // date if present). The prompt is locked to forbid invented
      // specifics — see paraphrase.ts. A Claude failure is
      // non-fatal: we fall back to an empty body and log a warning.
      let body = entry.body;
      if (!body) {
        if (!ai().configured()) {
          console.warn(`[news-sync] no body and ANTHROPIC_API_KEY unset — skipping paraphrase for ${entry.share_url}`);
        } else {
          try {
            body = await paraphraseTitle(
              { title: entry.title, event_date: entry.event_date },
              { callClaude, model: modelName(), names: ctx.names },
            );
            console.log(
              `[news-sync] paraphrased share_url=${entry.share_url} → "${body.slice(0, 80)}${body.length > 80 ? "…" : ""}"`,
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : "unknown error";
            console.warn(`[news-sync] paraphrase failed for ${entry.share_url}: ${msg} — falling back to empty body`);
          }
        }
      }

      const record = await ownProcesses().create({
        definition: { type: "civic.news", version: "0.1" },
        title: entry.title,
        // Body is RSS description verbatim when present, else a
        // strict Claude paraphrase of the title, else empty.
        description: body,
        createdBy: CRON_ACTOR,
        // Note: we do NOT pass eventTimestamp here. Newly-synced
        // posts come in within a day of the site publishing them, so
        // pubDate ≈ now anyway, and backdating new events would
        // push them outside the digest's 24h window. The eventTimestamp
        // override remains available on createProcess for one-off
        // backfills / migrations that need it.
        // No thumbnails (Slice 13.1): Wix's document-scan thumbnails are
        // unreadable noise; cards look better without them.
        state: { title: entry.title, body, source },
      });

      await emitNewsPublished(record, CRON_ACTOR);

      record.status = "finalized";
      await ownProcesses().saveState(record);

      ctx.existing.add(entry.share_url);
      console.log(
        `[news-sync] created process=${record.id} feed=${feed.id} share_url=${entry.share_url} body_len=${body.length} body_source=${entry.body ? "rss" : body ? "paraphrase" : "empty"} duration_ms=${Date.now() - entryStart}`,
      );
      report.created += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "unknown error";
      console.warn(
        `[news-sync] failed share_url=${entry.share_url} error=${msg} duration_ms=${Date.now() - entryStart}`,
      );
      report.failed += 1;
    }
  }
}

/**
 * One hub's run, inside that hub's scope. Every value it reads — enabled,
 * feeds, cap, jurisdiction, author labels, the names in the paraphrase
 * prompt — is the hub in scope's, and there is no default that could stand in
 * for a hub that set nothing.
 */
export const newsSyncJob: JobRunner = async (): Promise<JobOutcome> => {
  const resolved = resolveNewsSyncConfig();
  if (resolved.status === "skipped") {
    return { status: 200, body: { skipped: true, reason: resolved.reason } };
  }

  const place = hubContext().placeName;
  const names: ParaphrasePlace = {
    place,
    governing_body: settingsOf("news_sync").public("copy.governing_body_name")?.trim() || null,
  };
  const started = Date.now();
  const today = todayIsoLocal();
  const reports: NewsFeedReport[] = [];

  try {
    const existing = await syncedShareUrls();
    for (const r of resolved.feeds) {
      const report: NewsFeedReport = {
        feed: r.feed.id,
        number: r.number,
        // Who its posts are shown as from: the feed's "From label", else the
        // hub's own government, named from its place ("Floyd County
        // Government" for Floyd, the label its synced posts have always
        // carried), else the neutral "Local Government" (./state.ts).
        from: newsFromLabel(r.feed.from_label, place),
        discovered: 0,
        created: 0,
        skipped_existing: 0,
        failed: 0,
      };
      reports.push(report);
      if (r.status === "invalid") {
        console.error(`[news-sync] feed ${r.number} not run: ${r.reason}`);
        report.error = r.reason;
        continue;
      }
      try {
        await runFeed(r, { cap: resolved.maxPerRun, today, existing, names }, report);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "unknown error";
        console.error(`[news-sync] feed ${r.number} failed:`, err);
        report.error = msg;
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown error";
    console.error("[news-sync] run failed:", err);
    return { status: 500, body: { error: msg } };
  }

  const sum = (k: "discovered" | "created" | "skipped_existing" | "failed") => reports.reduce((n, f) => n + f[k], 0);
  const duration_ms = Date.now() - started;
  const totals = {
    discovered: sum("discovered"),
    created: sum("created"),
    skipped_existing: sum("skipped_existing"),
    failed: sum("failed"),
    duration_ms,
    feeds: reports,
  };
  console.log(
    `[news-sync] run complete feeds=${reports.length} discovered=${totals.discovered} created=${totals.created} skipped_existing=${totals.skipped_existing} failed=${totals.failed} duration_ms=${duration_ms}`,
  );

  const broken = reports.filter((f) => f.error);
  if (broken.length === reports.length) {
    // Nothing could run: the run failed, as a hub's one broken feed always has.
    const error = reports.length === 1 ? broken[0]!.error! : broken.map((f) => `Feed ${f.number}: ${f.error}`).join(" ");
    return { status: 500, body: { ...totals, error } };
  }
  return { status: 200, body: totals };
};
