// civic.news_sync — finding a site's feed from any page on it (2026-12-01)
//
// Admins paste the page they know ("https://www.floydcova.gov/news"), not the
// feed behind it ("…/blog-feed.xml"). findFeed() takes either:
//
//   1. the address itself, when it already is an RSS or Atom feed;
//   2. else the page's <link rel="alternate" type="application/rss+xml"> (or
//      Atom), each one tried in order;
//   3. else the connector's own guess from the site (Wix: <origin>/blog-feed.xml).
//
// Used by the job on every run (so a feed saved before it was tested still
// works) and by the panel's "Test feed" (./../testFeed.ts), which saves the
// address that worked. It only reads: it copies nothing in and makes no model
// call. Every fetch goes through the hub's `web` adapter, which refuses an
// internal address (by name, by redirect or by DNS answer), times out and caps
// the size (src/utils/ssrfGuard.ts).

import * as cheerio from "cheerio";
import type { FetchTextFn, NewsConnector, NewsEntry } from "./models.js";

/** The page fetch (an HTML accept header) and the feed fetch (an XML one), both the `web` adapter's. */
export interface FindFeedDeps {
  fetchPage: FetchTextFn;
  fetchFeed: FetchTextFn;
}

/** What an admin reads when nothing at the address is a feed. */
export const NOT_A_FEED = "That address isn't a news feed. Paste your site's news or blog page and we'll find its feed.";

export type FoundFeed =
  | { ok: true; feedUrl: string; entries: NewsEntry[] }
  | { ok: false; error: string };

/** Whether a body is an RSS (0.9x/1.0/2.0) or Atom document. */
export function looksLikeFeed(body: string): boolean {
  const head = body.slice(0, 4000).replace(/^﻿/, "").trimStart();
  if (/<rss[\s>]/i.test(head) || /<rdf:RDF[\s>]/i.test(head)) return true;
  return /<feed[\s>]/i.test(head) && head.includes("http://www.w3.org/2005/Atom");
}

/** The feeds a page names in its <link rel="alternate">, as absolute http(s) addresses, in order. */
export function feedLinksIn(html: string, pageUrl: string): string[] {
  const $ = cheerio.load(html);
  const out: string[] = [];
  $("link[href]").each((_i, el) => {
    const rel = ($(el).attr("rel") ?? "").toLowerCase().split(/\s+/);
    const type = ($(el).attr("type") ?? "").toLowerCase().trim();
    if (!rel.includes("alternate")) return;
    if (type !== "application/rss+xml" && type !== "application/atom+xml") return;
    try {
      const u = new URL($(el).attr("href")!, pageUrl);
      if ((u.protocol === "https:" || u.protocol === "http:") && !out.includes(u.href)) out.push(u.href);
    } catch {
      /* not an address */
    }
  });
  return out;
}

/** The address an admin typed, as an http(s) URL, or null. */
export function webAddress(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
}

/**
 * Find the feed for an address and read it through the connector. Fetches at
 * most the page, the feeds it names (up to three) and the connector's guess.
 */
export async function findFeed(address: string, connector: NewsConnector, deps: FindFeedDeps): Promise<FoundFeed> {
  const page = webAddress(address);
  if (!page) return { ok: false, error: "The feed address must be a full web address starting with https://." };

  const read = async (feedUrl: string, body: string): Promise<FoundFeed> => ({
    ok: true,
    feedUrl,
    entries: await connector.discover({ connector: connector.id, source_url: feedUrl }, { fetchText: async () => body }),
  });

  const tried = new Set<string>();
  let reachError: string | null = null;
  const fetchFeed = async (url: string): Promise<string | null> => {
    if (tried.has(url)) return null;
    tried.add(url);
    try {
      const body = await deps.fetchFeed(url);
      return looksLikeFeed(body) ? body : null;
    } catch {
      return null;
    }
  };

  // 1. The address itself: one fetch when it is the feed (every run after the
  // first test). A page served whatever the Accept header says is read as the
  // page; one that refuses the feed's Accept header is fetched again as a page.
  let html: string | null = null;
  tried.add(page.href);
  for (const fetch of [deps.fetchFeed, deps.fetchPage]) {
    try {
      const body = await fetch(page.href);
      if (looksLikeFeed(body)) return read(page.href, body);
      html = body;
      break;
    } catch (err) {
      reachError = err instanceof Error ? err.message : String(err);
    }
  }

  // 2. The feeds the page names.
  if (html) {
    for (const url of feedLinksIn(html, page.href).slice(0, 3)) {
      const body = await fetchFeed(url);
      if (body) return read(url, body);
    }
  }

  // 3. The connector's guess from the site.
  const guess = connector.feedFor?.(page);
  if (guess) {
    const body = await fetchFeed(guess);
    if (body) return read(guess, body);
  }

  if (reachError && !html) return { ok: false, error: `Could not open that address (${reachError}). ${NOT_A_FEED}` };
  return { ok: false, error: NOT_A_FEED };
}
