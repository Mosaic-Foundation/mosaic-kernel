// civic.news_sync — one hub's configuration, from its settings and nothing else
//
// Kept apart from the controller so the rule it enforces can be tested without
// a database: the connectors and the feeds come from the hub in scope, there
// are no defaults, and a hub that has configured none is simply not using the
// plugin.
//
// A hub may have several feeds (2026-12-01, ../feeds.ts); each resolves on its
// own, so one set up wrongly does not stop the others.

import { settingsOf } from "@civic-social/plugin-sdk";
import { NEWS_CONNECTORS, newsConnectorFor } from "./connectors/index.js";
import { LEGACY_KEYS, NEWS_FEEDS_KEY, hasFeedList, newsFeeds, type NewsFeed } from "../feeds.js";
import type { NewsSyncConfig } from "./models.js";

const DEFAULT_MAX_PER_RUN = 5;

const settings = () => settingsOf("news_sync");

/** One feed, resolved; `number` is its place in the hub's list ("Feed 2"). */
export type NewsFeedResolution =
  /** Configured and ready to run. */
  | { status: "ready"; feed: NewsFeed; number: number; cfg: NewsSyncConfig }
  /** Set up wrongly. A failure — the operator meant something and it will not run. */
  | { status: "invalid"; feed: NewsFeed; number: number; reason: string };

export type NewsSyncResolution =
  /** At least one feed is set up (each feed ready or invalid on its own); the cap is per feed. */
  | { status: "ready"; feeds: NewsFeedResolution[]; maxPerRun: number }
  /** Switched off, or never set up. Not a failure: most hubs have no feed. */
  | { status: "skipped"; reason: string };

/** Where an admin fixes a feed: the single setting for a hub not yet saved as a list, else the list's feed number. */
function where(name: "connector" | "source_url", index: number, listed: boolean): string {
  return listed ? `${NEWS_FEEDS_KEY} (Feed ${index + 1}, ${name})` : LEGACY_KEYS[name];
}

/**
 * One feed: ready, or invalid with why. A feed with neither a connector nor an
 * address is left out by the caller.
 */
export function resolveNewsFeed(feed: NewsFeed, index: number, listed: boolean): NewsFeedResolution {
  const { connector, source_url } = feed;
  const number = index + 1;
  const known = Object.keys(NEWS_CONNECTORS).join(", ");
  if (!connector) {
    return {
      status: "invalid",
      feed,
      number,
      reason: `${where("source_url", index, listed)} is set but ${where("connector", index, listed)} is not. Known connectors: ${known}.`,
    };
  }
  if (!newsConnectorFor(connector)) {
    return { status: "invalid", feed, number, reason: `Unknown ${where("connector", index, listed)} "${connector}". Known: ${known}.` };
  }
  if (!source_url) {
    return { status: "invalid", feed, number, reason: `${where("source_url", index, listed)} must be set for the "${connector}" connector.` };
  }
  return { status: "ready", feed, number, cfg: { connector, source_url } };
}

/**
 * Resolve news sync for the hub in scope.
 *
 * `plugin.news_sync.enabled` defaults to on, like every plugin, so "enabled"
 * alone does not mean a hub wants news: a hub uses news sync when one of its
 * feeds names a connector or an address. None → skipped. A feed with one and
 * not the other → that feed is invalid, because that is a half-finished setup
 * rather than an absent one.
 */
export function resolveNewsSyncConfig(): NewsSyncResolution {
  if (!settings().enabled()) {
    return { status: "skipped", reason: "news sync disabled" };
  }
  const read = (key: string) => settings().get(key.replace(/^plugin\.news_sync\./, ""));
  const listed = hasFeedList(read);
  const feeds = newsFeeds(read)
    .map((feed, index) => ({ feed, index }))
    .filter(({ feed }) => feed.connector || feed.source_url);
  if (feeds.length === 0) {
    return { status: "skipped", reason: "news sync not configured" };
  }
  return {
    status: "ready",
    feeds: feeds.map(({ feed, index }) => resolveNewsFeed(feed, index, listed)),
    maxPerRun: maxPerRun(),
  };
}

function maxPerRun(): number {
  const raw = settings().get("max_per_run")?.trim();
  if (!raw) return DEFAULT_MAX_PER_RUN;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_MAX_PER_RUN;
  return Math.floor(n);
}
