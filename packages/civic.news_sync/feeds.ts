// News Sync's feeds: a hub may copy in several news feeds (Adam, 2026-12-01),
// each with its own kind of feed, address, "From" label and pill. Pure: shared
// by the job, the settings check, the feed card and the Plugins panel.
//
// Two settings hold them, joined by each feed's id:
//
//   plugin.news_sync.feeds         [{ id, connector, source_url, feed_url? }]   admin-only
//   plugin.news_sync.feed_labels   [{ id, from_label, pill_label }]  public
//
// The labels are public because every card prints them; where a feed is read
// from stays admin-only, like every other plugin setting.
//
// A hub set up before then has the four single settings instead
// (plugin.news_sync.connector, source_url, from_label, pill_label). While
// neither list is set, those are read as Feed 1, under the id "feed-1", and the
// posts copied in then (which carry no feed id) belong to it. The first save
// from the Plugins panel writes both lists and empties the four.
//
// A feed's id never changes and is never reused, so a post keeps the feed it
// came from: its card shows that feed's labels as they are now. A post whose
// feed was removed shows the labels it was copied in with.

import { DEFAULT_NEWS_PILL } from "./models.js";
import { NEWS_CONNECTOR_OPTIONS } from "./sync/connectors/options.js";

export const NEWS_FEEDS_KEY = "plugin.news_sync.feeds";
export const NEWS_FEED_LABELS_KEY = "plugin.news_sync.feed_labels";

/** The single settings a hub had before it could have several feeds. */
export const LEGACY_KEYS = {
  connector: "plugin.news_sync.connector",
  source_url: "plugin.news_sync.source_url",
  from_label: "plugin.news_sync.from_label",
  pill_label: "plugin.news_sync.pill_label",
} as const;

/** The id the single feed of a hub set up before 2026-12-01 is read under, and its posts' feed. */
export const LEGACY_FEED_ID = "feed-1";

/** At most this many feeds per hub. */
export const NEWS_FEEDS_MAX = 10;
export const FROM_LABEL_MAX = 80;
export const PILL_LABEL_MAX = 40;
export const SOURCE_URL_MAX = 500;

const FEED_ID_SHAPE = /^feed-[a-z0-9]{1,24}$/;

/** Where one feed is read from (plugin.news_sync.feeds). */
export interface NewsFeedSource {
  id: string;
  /** A connector id ("wix-cms"), or "" while not chosen. */
  connector: string;
  /** The address the admin gave: the feed, or any page on the site (./sync/discover.ts), or "" while not set. */
  source_url: string;
  /**
   * The feed found from it by the panel's test, or "" when not tested since
   * the address changed. The job reads this first and finds the feed again
   * from source_url when it is empty or stops working.
   */
  feed_url: string;
}

/** How one feed's posts read (plugin.news_sync.feed_labels). Empty means the default. */
export interface NewsFeedLabels {
  id: string;
  from_label: string;
  pill_label: string;
}

export type NewsFeed = NewsFeedSource & NewsFeedLabels;

type Read = (key: string) => string | null | undefined;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function parseList(raw: string | null | undefined): Record<string, unknown>[] | null {
  const text = raw?.trim();
  if (!text) return null;
  try {
    const list: unknown = JSON.parse(text);
    return Array.isArray(list) ? list.filter((e): e is Record<string, unknown> => !!e && typeof e === "object") : null;
  } catch {
    return null;
  }
}

/** The feeds' sources as stored, or null when the list is not set (or unreadable). */
export function parseFeedSources(raw: string | null | undefined): NewsFeedSource[] | null {
  const list = parseList(raw);
  if (!list) return null;
  return list
    .filter((e) => typeof e.id === "string" && FEED_ID_SHAPE.test(e.id))
    .map((e) => ({ id: e.id as string, connector: str(e.connector), source_url: str(e.source_url), feed_url: str(e.feed_url) }));
}

/** The feeds' labels as stored, or null when the list is not set (or unreadable). */
export function parseFeedLabels(raw: string | null | undefined): NewsFeedLabels[] | null {
  const list = parseList(raw);
  if (!list) return null;
  return list
    .filter((e) => typeof e.id === "string" && FEED_ID_SHAPE.test(e.id))
    .map((e) => ({ id: e.id as string, from_label: str(e.from_label), pill_label: str(e.pill_label) }));
}

/** Whether the hub has saved its feeds as a list (else the single settings stand for Feed 1). */
export function hasFeedList(read: Read): boolean {
  return parseFeedSources(read(NEWS_FEEDS_KEY)) !== null || parseFeedLabels(read(NEWS_FEED_LABELS_KEY)) !== null;
}

/** A hub set up before the list: its single settings as Feed 1, or no feed when it set none. */
function legacyFeeds(read: Read): NewsFeed[] {
  const feed: NewsFeed = {
    id: LEGACY_FEED_ID,
    connector: str(read(LEGACY_KEYS.connector)),
    source_url: str(read(LEGACY_KEYS.source_url)),
    feed_url: "",
    from_label: str(read(LEGACY_KEYS.from_label)),
    pill_label: str(read(LEGACY_KEYS.pill_label)),
  };
  return feed.connector || feed.source_url || feed.from_label || feed.pill_label ? [feed] : [];
}

/**
 * Every feed, in order, with its source and labels. Reads admin-only settings:
 * the server and the Plugins panel only. A feed is listed by its source; labels
 * with no source are dropped.
 */
export function newsFeeds(read: Read): NewsFeed[] {
  if (!hasFeedList(read)) return legacyFeeds(read);
  const sources = parseFeedSources(read(NEWS_FEEDS_KEY)) ?? [];
  const labels = new Map((parseFeedLabels(read(NEWS_FEED_LABELS_KEY)) ?? []).map((l) => [l.id, l]));
  return sources.map((s) => ({
    ...s,
    from_label: labels.get(s.id)?.from_label ?? "",
    pill_label: labels.get(s.id)?.pill_label ?? "",
  }));
}

/**
 * Every feed's labels, in order, from public settings alone: what a card, a
 * News item's page and the feed's filter read. A hub set up before the list
 * has its single labels as Feed 1's (its source is not public, so Feed 1 is
 * listed whether or not it has one).
 */
export function newsFeedLabels(read: Read): NewsFeedLabels[] {
  if (hasFeedList(read)) return parseFeedLabels(read(NEWS_FEED_LABELS_KEY)) ?? [];
  return [{ id: LEGACY_FEED_ID, from_label: str(read(LEGACY_KEYS.from_label)), pill_label: str(read(LEGACY_KEYS.pill_label)) }];
}

/** The feed a post came from: the one it names, else (copied in before several feeds) Feed 1. */
export function feedIdOf(postFeed: string | null | undefined): string {
  return postFeed?.trim() || LEGACY_FEED_ID;
}

/** The labels of the feed a post came from, or undefined when that feed was removed. */
export function labelsOfPost(postFeed: string | null | undefined, labels: readonly NewsFeedLabels[]): NewsFeedLabels | undefined {
  const id = feedIdOf(postFeed);
  return labels.find((l) => l.id === id);
}

/** A feed's pill as shown: its own, else "News". */
export function feedPill(labels: Pick<NewsFeedLabels, "pill_label"> | undefined): string {
  return labels?.pill_label.trim() || DEFAULT_NEWS_PILL;
}

/**
 * The feed's filter pills: one per distinct pill label (case and spacing
 * aside), in the order the feeds are listed, each with the feeds it covers.
 * Two feeds with the same pill share a filter. No feeds: one "News".
 */
export function pillGroups(labels: readonly NewsFeedLabels[]): Array<{ label: string; feeds: string[] }> {
  const groups: Array<{ label: string; feeds: string[] }> = [];
  for (const l of labels) {
    const label = feedPill(l);
    const same = groups.find((g) => g.label.toLowerCase() === label.toLowerCase());
    if (same) same.feeds.push(l.id);
    else groups.push({ label, feeds: [l.id] });
  }
  return groups.length > 0 ? groups : [{ label: DEFAULT_NEWS_PILL, feeds: [] }];
}

/** An id for a new feed: never one in use, and (being random) never one a removed feed had. */
export function newFeedId(taken: readonly string[], random: () => number = Math.random): string {
  for (;;) {
    const id = `feed-${Math.floor(random() * 36 ** 6).toString(36).padStart(6, "0")}`;
    if (!taken.includes(id)) return id;
  }
}

/** The two lists' stored values for these feeds ("" for none). */
export function feedSettingValues(feeds: readonly NewsFeed[]): { sources: string; labels: string } {
  if (feeds.length === 0) return { sources: "", labels: "" };
  return {
    sources: JSON.stringify(
      feeds.map((f) => ({
        id: f.id,
        connector: f.connector.trim(),
        source_url: f.source_url.trim(),
        ...(f.feed_url.trim() ? { feed_url: f.feed_url.trim() } : {}),
      })),
    ),
    labels: JSON.stringify(feeds.map((f) => ({ id: f.id, from_label: f.from_label.trim(), pill_label: f.pill_label.trim() }))),
  };
}

/**
 * What is wrong with a value of either list, or null (the package's
 * checkSetting, on save). An empty value is no feeds. A feed may be saved half
 * set up (the job reports it), as the single settings could be.
 */
export function feedSettingProblem(key: string, value: string): string | null {
  if (key !== NEWS_FEEDS_KEY && key !== NEWS_FEED_LABELS_KEY) return null;
  if (!value.trim()) return null;
  let list: unknown;
  try {
    list = JSON.parse(value);
  } catch {
    return "must be a list of feeds.";
  }
  if (!Array.isArray(list)) return "must be a list of feeds.";
  if (list.length > NEWS_FEEDS_MAX) return `can hold at most ${NEWS_FEEDS_MAX} feeds.`;
  const ids = new Set<string>();
  for (const [i, entry] of list.entries()) {
    const e = (entry ?? {}) as Record<string, unknown>;
    const n = `Feed ${i + 1}`;
    if (typeof e.id !== "string" || !FEED_ID_SHAPE.test(e.id)) return `${n} has no id.`;
    if (ids.has(e.id)) return `${n} has the same id as another feed.`;
    ids.add(e.id);
    if (key === NEWS_FEEDS_KEY) {
      const connector = typeof e.connector === "string" ? e.connector.trim() : "";
      if (connector && !(NEWS_CONNECTOR_OPTIONS as readonly string[]).includes(connector)) {
        return `${n}: the kind of feed must be one of: ${NEWS_CONNECTOR_OPTIONS.join(", ")}.`;
      }
      for (const field of ["source_url", "feed_url"] as const) {
        const url = typeof e[field] === "string" ? (e[field] as string).trim() : "";
        if (!url) continue;
        let u: URL | null = null;
        try {
          u = new URL(url);
        } catch {
          /* refused below */
        }
        if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) return `${n}: the feed address must be a full web address starting with https://.`;
        if (url.length > SOURCE_URL_MAX) return `${n}: the feed address is longer than ${SOURCE_URL_MAX} characters.`;
      }
    } else {
      for (const [field, max, name] of [
        ["from_label", FROM_LABEL_MAX, "From label"],
        ["pill_label", PILL_LABEL_MAX, "Pill label"],
      ] as const) {
        const v = e[field];
        if (v !== undefined && typeof v !== "string") return `${n}: the ${name} must be text.`;
        const t = (v ?? "").trim();
        if (/[\r\n]/.test(t)) return `${n}: the ${name} must be one line.`;
        if (t.length > max) return `${n}: the ${name} is longer than ${max} characters.`;
      }
    }
  }
  return null;
}
