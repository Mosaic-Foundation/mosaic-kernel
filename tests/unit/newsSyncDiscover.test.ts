import { describe, expect, it } from "vitest";
import { NOT_A_FEED, feedLinksIn, findFeed, looksLikeFeed, wixCmsNewsConnector } from "../../packages/civic.news_sync/sync/index.js";
import { wixBlogFeed } from "../fixtures/hubs/wix-blog-feed.js";

/**
 * Finding a feed from any page on a site (2026-12-01): Adam pasted
 * https://www.floydcova.gov/news and only …/blog-feed.xml worked. The address
 * may be the feed, a page that names its feed, or a Wix page whose feed is at
 * the site's /blog-feed.xml. Nothing here reaches the network.
 */

const SITE = "https://www.town.example";
const FEED = `${SITE}/blog-feed.xml`;
const page = (head = "") => `<!doctype html><html><head><title>News</title>${head}</head><body><h1>News</h1></body></html>`;

/** Fetchers over a map of address → body; a missing address is a 404. Records each fetch. */
function web(bodies: Record<string, string>) {
  const fetched: string[] = [];
  const get = (kind: string) => async (url: string) => {
    fetched.push(`${kind} ${url}`);
    if (!(url in bodies)) throw new Error(`404 ${url}`);
    return bodies[url]!;
  };
  return { deps: { fetchFeed: get("feed"), fetchPage: get("page") }, fetched };
}

describe("findFeed", () => {
  it("takes an address that already is the feed, in one fetch", async () => {
    const { deps, fetched } = web({ [FEED]: wixBlogFeed(SITE) });
    const r = await findFeed(FEED, wixCmsNewsConnector, deps);
    expect(r.ok && r.feedUrl).toBe(FEED);
    expect(r.ok && r.entries.length).toBe(3);
    expect(fetched).toEqual([`feed ${FEED}`]);
  });

  it("follows the page's link rel=alternate to its feed", async () => {
    const named = `${SITE}/news/rss.xml`;
    const { deps } = web({
      [`${SITE}/news`]: page(`<link rel="alternate" type="application/rss+xml" title="News" href="/news/rss.xml">`),
      [named]: wixBlogFeed(SITE),
    });
    const r = await findFeed(`${SITE}/news`, wixCmsNewsConnector, deps);
    expect(r.ok && r.feedUrl).toBe(named);
  });

  it("falls back to a Wix site's /blog-feed.xml when the page names no feed (Floyd's /news)", async () => {
    const { deps, fetched } = web({ [`${SITE}/news`]: page(), [FEED]: wixBlogFeed(SITE) });
    const r = await findFeed(`${SITE}/news`, wixCmsNewsConnector, deps);
    expect(r.ok && r.feedUrl).toBe(FEED);
    expect(fetched).toEqual([`feed ${SITE}/news`, `feed ${FEED}`]);
  });

  it("fetches a page that refuses the feed's Accept header again as a page", async () => {
    const { deps } = web({ [FEED]: wixBlogFeed(SITE) });
    const refusing = {
      fetchFeed: async (url: string) => (url === `${SITE}/news` ? Promise.reject(new Error("406")) : deps.fetchFeed(url)),
      fetchPage: async (url: string) => (url === `${SITE}/news` ? page() : deps.fetchPage(url)),
    };
    const r = await findFeed(`${SITE}/news`, wixCmsNewsConnector, refusing);
    expect(r.ok && r.feedUrl).toBe(FEED);
  });

  it("says plainly when nothing at the address is a feed", async () => {
    const { deps } = web({ [`${SITE}/about`]: page() });
    expect(await findFeed(`${SITE}/about`, wixCmsNewsConnector, deps)).toEqual({ ok: false, error: NOT_A_FEED });
  });

  it("says it could not open an address that answers nothing", async () => {
    const { deps } = web({});
    const r = await findFeed(`${SITE}/news`, wixCmsNewsConnector, deps);
    expect(!r.ok && r.error).toMatch(/^Could not open that address \(404 .*\)\. That address isn't a news feed/);
  });

  it("refuses anything but an http(s) address, before any fetch", async () => {
    const { deps, fetched } = web({});
    for (const bad of ["file:///etc/passwd", "ftp://town.example/feed", "javascript:alert(1)", "not a url"]) {
      expect((await findFeed(bad, wixCmsNewsConnector, deps)).ok).toBe(false);
    }
    expect(fetched).toEqual([]);
  });
});

describe("what counts as a feed, and the feeds a page names", () => {
  it("RSS, RDF and Atom are feeds; HTML is not", () => {
    expect(looksLikeFeed(wixBlogFeed(SITE))).toBe(true);
    expect(looksLikeFeed('<?xml version="1.0"?><rdf:RDF xmlns:rdf="x"></rdf:RDF>')).toBe(true);
    expect(looksLikeFeed('<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>x</title></feed>')).toBe(true);
    expect(looksLikeFeed(page())).toBe(false);
  });

  it("lists RSS and Atom alternates, absolute, in order, http(s) only", () => {
    const html = page(
      `<link rel="alternate" type="application/atom+xml" href="https://elsewhere.example/atom">` +
        `<link rel="alternate" type="application/rss+xml" href="feed.xml">` +
        `<link rel="stylesheet" type="text/css" href="a.css">` +
        `<link rel="alternate" type="application/rss+xml" href="javascript:alert(1)">`,
    );
    expect(feedLinksIn(html, `${SITE}/news/`)).toEqual(["https://elsewhere.example/atom", `${SITE}/news/feed.xml`]);
  });
});
