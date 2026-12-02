import { describe, expect, it } from "vitest";
import { runWithHub } from "../../src/config/hubContext.js";
import { resolveNewsSyncConfig } from "../../packages/civic.news_sync/sync/index.js";
import {
  LEGACY_FEED_ID,
  NEWS_FEEDS_KEY,
  NEWS_FEED_LABELS_KEY,
  feedSettingProblem,
  feedSettingValues,
  labelsOfPost,
  newFeedId,
  newsFeedLabels,
  newsFeeds,
  pillGroups,
  type NewsFeed,
} from "../../packages/civic.news_sync/feeds.js";
import { newsCard } from "../../packages/civic.news_sync/feed.js";
import { createNewsState, newsPayload, newsReadModel } from "../../packages/civic.news_sync/state.js";
import { newsFromNow, newsPillNow } from "../../packages/civic.news_sync/models.js";
import { pluginSetupStatus } from "../../src/shared/pluginSetup.js";
import { ATHENS_HUB } from "../fixtures/hubs/index.js";

/**
 * News Sync with several feeds (Adam, 2026-12-01): each feed its own kind,
 * address, From label and Pill label; a hub set up with the single settings
 * before then reads them as Feed 1, and its posts keep the labels they show.
 */

const FLOYD_LEGACY = {
  "plugin.news_sync.connector": "wix-cms",
  "plugin.news_sync.source_url": "https://www.floydcova.gov/blog-feed.xml",
  "plugin.news_sync.from_label": "Floyd County Government",
  "plugin.news_sync.pill_label": "County news",
};

const reader = (s: Record<string, string>) => (k: string) => s[k];

const feed = (id: string, over: Partial<NewsFeed> = {}): NewsFeed => ({
  id,
  connector: "wix-cms",
  source_url: `https://${id}.example/blog-feed.xml`,
  feed_url: "",
  from_label: "",
  pill_label: "",
  ...over,
});

/** A hub's settings holding these feeds as the two lists. */
function listed(feeds: NewsFeed[], extra: Record<string, string> = {}): Record<string, string> {
  const { sources, labels } = feedSettingValues(feeds);
  return { [NEWS_FEEDS_KEY]: sources, [NEWS_FEED_LABELS_KEY]: labels, ...extra };
}

describe("feeds: the single settings of a hub set up before are Feed 1", () => {
  it("reads the four single settings as Feed 1, id feed-1", () => {
    expect(newsFeeds(reader(FLOYD_LEGACY))).toEqual([
      {
        id: LEGACY_FEED_ID,
        connector: "wix-cms",
        source_url: "https://www.floydcova.gov/blog-feed.xml",
        feed_url: "",
        from_label: "Floyd County Government",
        pill_label: "County news",
      },
    ]);
  });

  it("gives the public its labels alone, as Feed 1's", () => {
    expect(newsFeedLabels(reader(FLOYD_LEGACY))).toEqual([
      { id: LEGACY_FEED_ID, from_label: "Floyd County Government", pill_label: "County news" },
    ]);
  });

  it("has no feed when nothing is set", () => {
    expect(newsFeeds(reader({}))).toEqual([]);
  });

  it("reads the lists once saved, and the single settings no more", () => {
    const s = listed([feed("feed-1", { pill_label: "County news" }), feed("feed-abc123", { pill_label: "Schools" })], {
      "plugin.news_sync.source_url": "https://stale.example/feed.xml",
    });
    expect(newsFeeds(reader(s)).map((f) => [f.id, f.source_url, f.pill_label])).toEqual([
      ["feed-1", "https://feed-1.example/blog-feed.xml", "County news"],
      ["feed-abc123", "https://feed-abc123.example/blog-feed.xml", "Schools"],
    ]);
  });

  it("resolves the legacy hub as one ready feed, and a listed hub's feeds each on its own", () => {
    const legacy = runWithHub(ATHENS_HUB, FLOYD_LEGACY, resolveNewsSyncConfig);
    expect(legacy.status === "ready" && legacy.feeds.map((f) => [f.feed.id, f.status])).toEqual([["feed-1", "ready"]]);

    const s = listed([feed("feed-1"), feed("feed-bad000", { connector: "" }), feed("feed-empty0", { connector: "", source_url: "" })]);
    const r = runWithHub(ATHENS_HUB, s, resolveNewsSyncConfig);
    // The empty feed is not set up: left out, not a failure.
    expect(r.status === "ready" && r.feeds.map((f) => [f.number, f.status])).toEqual([
      [1, "ready"],
      [2, "invalid"],
    ]);
    const bad = r.status === "ready" ? r.feeds[1] : undefined;
    expect(bad?.status === "invalid" && bad.reason).toContain("Feed 2");
  });

  it("needs setup until one feed has both a kind and an address", () => {
    const status = (s: Record<string, string>) => pluginSetupStatus("news_sync", reader(s), () => false);
    expect(status(FLOYD_LEGACY)).toBeNull();
    expect(status(listed([feed("feed-1", { source_url: "" })]))).not.toBeNull();
    expect(status(listed([feed("feed-1", { source_url: "" }), feed("feed-2abc")]))).toBeNull();
  });
});

describe("feeds: each post shows the labels of the feed it came from", () => {
  const labels = newsFeedLabels(
    reader(listed([feed("feed-1", { from_label: "Floyd County Government", pill_label: "County news" }), feed("feed-sch001", { from_label: "Floyd County Schools", pill_label: "Schools" })])),
  );

  it("names a post's feed by its id; a post with none is Feed 1's", () => {
    expect(labelsOfPost("feed-sch001", labels)?.pill_label).toBe("Schools");
    expect(labelsOfPost(undefined, labels)?.pill_label).toBe("County news");
    expect(labelsOfPost(null, labels)?.from_label).toBe("Floyd County Government");
  });

  it("a removed feed's posts fall back to the labels they were copied in with", () => {
    const own = labelsOfPost("feed-gone00", labels);
    expect(own).toBeUndefined();
    expect(newsPillNow(own?.pill_label, "Old pill")).toBe("Old pill");
    expect(newsFromNow(own?.from_label, "Old source")).toBe("Old source");
  });

  it("an empty label on the feed leaves the post's own", () => {
    const blank = { id: "feed-1", from_label: "", pill_label: "" };
    expect(newsPillNow(blank.pill_label, "News")).toBe("News");
    expect(newsFromNow(blank.from_label, "Floyd County Government")).toBe("Floyd County Government");
  });

  it("Floyd's old posts keep exactly the labels they show today", () => {
    // Today: the hub's single settings as set now, else the post's own.
    const today = (from: string, pill: string) => ({
      pill: FLOYD_LEGACY["plugin.news_sync.pill_label"] || pill,
      from: FLOYD_LEGACY["plugin.news_sync.from_label"] || from,
    });
    // Now: Feed 1's labels, from the same settings, for a post with no feed id.
    const own = labelsOfPost(undefined, newsFeedLabels(reader(FLOYD_LEGACY)));
    const now = (from: string, pill: string) => ({ pill: newsPillNow(own?.pill_label, pill), from: newsFromNow(own?.from_label, from) });
    for (const [from, pill] of [["Floyd County Government", "News"], ["Floyd County Gov", "Announcement"]]) {
      expect(now(from!, pill!)).toEqual(today(from!, pill!));
    }
  });

  it("stores the feed on the post, in its read model and its event, and the card's group is it", () => {
    const state = createNewsState({
      title: "Burn ban lifted",
      body: "",
      source: { share_url: "https://x.example/post/burn-ban", feed: "feed-sch001", label: "Floyd County Schools", pill: "Schools" },
    });
    expect(state.source.feed).toBe("feed-sch001");
    expect(newsReadModel(state, { id: "p1", createdAt: state.created_at }).feed).toBe("feed-sch001");
    const payload = newsPayload(state);
    expect((payload.source as { feed?: string }).feed).toBe("feed-sch001");
    expect(newsCard({ news: payload }, "https://x.example/post/burn-ban")).toMatchObject({ group: "feed-sch001", pill: "Schools" });
  });

  it("a post copied in before several feeds is in Feed 1's group", () => {
    const card = newsCard({ news: { title: "Old", source: { share_url: "https://x.example/post/old", pill: "News" } } }, "https://x.example/post/old");
    expect(card.group).toBe(LEGACY_FEED_ID);
  });
});

describe("feeds: one filter per distinct pill label", () => {
  it("groups feeds sharing a pill (case aside), in the feeds' order, with News for an empty one", () => {
    expect(
      pillGroups([
        { id: "feed-1", from_label: "", pill_label: "County news" },
        { id: "feed-a", from_label: "", pill_label: "" },
        { id: "feed-b", from_label: "", pill_label: "county news" },
        { id: "feed-c", from_label: "", pill_label: "News" },
      ]),
    ).toEqual([
      { label: "County news", feeds: ["feed-1", "feed-b"] },
      { label: "News", feeds: ["feed-a", "feed-c"] },
    ]);
  });

  it("one feed, or none, is one filter", () => {
    expect(pillGroups(newsFeedLabels(reader(FLOYD_LEGACY)))).toEqual([{ label: "County news", feeds: ["feed-1"] }]);
    expect(pillGroups(newsFeedLabels(reader({})))).toEqual([{ label: "News", feeds: ["feed-1"] }]);
    expect(pillGroups([])).toEqual([{ label: "News", feeds: [] }]);
  });
});

describe("feeds: what the settings check refuses", () => {
  const sources = (list: unknown) => feedSettingProblem(NEWS_FEEDS_KEY, JSON.stringify(list));
  const labels = (list: unknown) => feedSettingProblem(NEWS_FEED_LABELS_KEY, JSON.stringify(list));

  it("accepts what the panel writes, half-set-up feeds included, and an empty list", () => {
    const { sources: s, labels: l } = feedSettingValues([feed("feed-1"), feed("feed-x1", { source_url: "" })]);
    expect(feedSettingProblem(NEWS_FEEDS_KEY, s)).toBeNull();
    expect(feedSettingProblem(NEWS_FEED_LABELS_KEY, l)).toBeNull();
    expect(feedSettingProblem(NEWS_FEEDS_KEY, "")).toBeNull();
    expect(feedSettingProblem("plugin.news_sync.source_url", "not json")).toBeNull();
  });

  it("refuses a bad list, a bad id, a repeated id, an unknown kind, a bad address, too many feeds and long labels", () => {
    expect(feedSettingProblem(NEWS_FEEDS_KEY, "{")).toMatch(/list of feeds/);
    expect(sources([{ id: "x", connector: "", source_url: "" }])).toMatch(/Feed 1 has no id/);
    expect(sources([{ id: "feed-1" }, { id: "feed-1" }])).toMatch(/Feed 2 has the same id/);
    expect(sources([{ id: "feed-1", connector: "granicus" }])).toMatch(/wix-cms/);
    expect(sources([{ id: "feed-1", source_url: "ftp://x.example" }])).toMatch(/https/);
    expect(sources(Array.from({ length: 11 }, (_, i) => ({ id: `feed-${i}` })))).toMatch(/at most 10/);
    expect(labels([{ id: "feed-1", pill_label: "x".repeat(41) }])).toMatch(/Pill label is longer than 40/);
    expect(labels([{ id: "feed-1", from_label: "a\nb" }])).toMatch(/one line/);
  });

  it("a new feed's id is never one in use", () => {
    let n = 0;
    const seq = [0, 0, 1 / 36 ** 6];
    const id = newFeedId(["feed-000000"], () => seq[n++]!);
    expect(id).toBe("feed-000001");
  });
});
