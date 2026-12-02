import { describe, expect, it } from "vitest";
import {
  feedHint,
  feedProblem,
  feedTitle,
  initialOpen,
  toggled,
  withAdded,
  withProblemsOpen,
} from "../../packages/civic.news_sync/feedAccordion.js";
import type { NewsFeed } from "../../packages/civic.news_sync/feeds.js";

/**
 * News Sync's feeds as an accordion on the Plugins panel (2026-12-02): which
 * feed starts open, what opens and closes it, and what its folded header says.
 * The panel (packages/civic.news_sync/ui.tsx) draws exactly what these decide.
 */

const feed = (id: string, over: Partial<NewsFeed> = {}): NewsFeed => ({
  id,
  connector: "wix-cms",
  source_url: "https://www.floydcova.gov/news",
  feed_url: "",
  from_label: "",
  pill_label: "",
  ...over,
});
const blank = (id: string) => feed(id, { connector: "", source_url: "" });

describe("which feeds are open", () => {
  it("one feed starts open; two or more all start closed", () => {
    expect([...initialOpen(["feed-1"])]).toEqual(["feed-1"]);
    expect([...initialOpen(["feed-1", "feed-abc"])]).toEqual([]);
    expect([...initialOpen(["feed-1", "feed-abc", "feed-def"])]).toEqual([]);
  });

  it("the header opens and closes its own feed and no other", () => {
    let open = initialOpen(["feed-1", "feed-abc"]);
    open = toggled(open, "feed-abc");
    expect([...open]).toEqual(["feed-abc"]);
    open = toggled(open, "feed-1");
    expect([...open].sort()).toEqual(["feed-1", "feed-abc"]);
    open = toggled(open, "feed-abc");
    expect([...open]).toEqual(["feed-1"]);
  });

  it("a feed just added opens; the others stay as they were", () => {
    const open = withAdded(new Set(["feed-1"]), "feed-new");
    expect([...open].sort()).toEqual(["feed-1", "feed-new"]);
    expect([...withAdded(new Set(), "feed-new")]).toEqual(["feed-new"]);
  });

  it("a feed with a problem opens by itself; one without stays closed", () => {
    const feeds = [feed("feed-1"), feed("feed-bad", { connector: "" }), blank("feed-new")];
    const open = withProblemsOpen(new Set(), feeds);
    expect([...open]).toEqual(["feed-bad"]);
    // Nothing more to open: the same set, so the panel doesn't draw again.
    expect(withProblemsOpen(open, feeds)).toBe(open);
  });
});

describe("what a folded feed's header says", () => {
  it("names it by its From label, else its pill, else its site, else New feed", () => {
    expect(feedTitle(feed("a", { from_label: "Floyd Schools", pill_label: "Schools" }))).toBe("Floyd Schools");
    expect(feedTitle(feed("a", { pill_label: "Schools" }))).toBe("Schools");
    expect(feedTitle(feed("a"))).toBe("www.floydcova.gov");
    expect(feedTitle(blank("a"))).toBe("New feed");
  });

  it("hints at the feed it reads, or the site when the title doesn't name it", () => {
    expect(feedHint(feed("a", { feed_url: "https://www.floydcova.gov/blog-feed.xml" }))).toEqual({
      text: "Using www.floydcova.gov",
      problem: false,
    });
    expect(feedHint(feed("a", { from_label: "Floyd County" }))).toEqual({ text: "www.floydcova.gov", problem: false });
    expect(feedHint(feed("a"))).toBeNull();
    expect(feedHint(blank("a"))).toBeNull();
  });

  it("shows a problem instead, marked as one", () => {
    expect(feedHint(feed("a", { connector: "" }))).toEqual({ text: "Choose the kind of feed", problem: true });
  });
});

describe("what counts as a problem", () => {
  it("an address and no kind, a kind and no address, an address that isn't http(s), a label too long", () => {
    expect(feedProblem(feed("a", { connector: "" }))).toBe("Choose the kind of feed");
    expect(feedProblem(feed("a", { source_url: "" }))).toBe("Add the feed's address");
    expect(feedProblem(feed("a", { source_url: "ftp://x.example/feed" }))).toBe("The address must start with https://");
    expect(feedProblem(feed("a", { from_label: "x".repeat(81) }))).toMatch(/From label is longer than 80/);
    expect(feedProblem(feed("a", { pill_label: "x".repeat(41) }))).toMatch(/Pill label is longer than 40/);
  });

  it("a set-up feed, and an empty new one, have none", () => {
    expect(feedProblem(feed("a"))).toBeNull();
    expect(feedProblem(blank("a"))).toBeNull();
  });
});
