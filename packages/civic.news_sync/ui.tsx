// civic.news's UI module: a post News Sync copied in from another site
// (manifest: ./manifest.ts). Its card opens the original; its page is its own
// (./ui/), built from the SDK's UI entry alone, and loads when first opened.
// Its filter pills above the feed, its card's pill and "From" line, and its
// panel on the Plugins page are its own too (kernel step 3, Nov 19).
//
// A hub may have several feeds (2026-12-01, ./feeds.ts): a post shows its own
// feed's labels as they are now, the feed has one filter pill per distinct
// pill label, and the panel lists the feeds as Feed 1, Feed 2, ...

import { lazy, useEffect, useId, useRef, useState } from "react";
import {
  Button,
  ChoiceField,
  HelpButton,
  TextField,
  UrlField,
  spaceNow,
  useSpace,
  type FeedKindUi,
  type FormApi,
  type ProcessUi,
} from "@civic-social/plugin-sdk/ui";
import { getNewsItem, testNewsFeed } from "./ui/api";
import { DEFAULT_NEWS_PILL, newsFromLabel, newsFromNow, newsPillNow } from "./models";
import {
  LEGACY_FEED_ID,
  LEGACY_KEYS,
  NEWS_FEEDS_KEY,
  NEWS_FEEDS_MAX,
  NEWS_FEED_LABELS_KEY,
  feedSettingValues,
  labelsOfPost,
  newFeedId,
  newsFeedLabels,
  newsFeeds,
  pillGroups,
  type NewsFeed,
} from "./feeds";
import { feedHint, feedProblem, feedTitle, initialOpen, toggled, withAdded, withProblemsOpen } from "./feedAccordion";
import "./ui/NewsSyncPanel.css";

const NewsItemPage = lazy(() => import("./ui/NewsItem"));

const newsKind: FeedKindUi = {
  card: ({ activity, id, data, getTitle, descSummary }) => {
    // A News item's own payload, or (copied in before the split) the announcement's.
    const own = (data.news ?? data.announcement) as { title?: string } | undefined;
    // Its feed's labels as set now name it, including a post copied in
    // before a change; a post whose feed was removed keeps its own.
    const feed = labelsOfPost(activity.group, newsFeedLabels(spaceNow().setting));
    return {
      title: own?.title ?? getTitle(id) ?? "News",
      summary: descSummary,
      pill: newsPillNow(feed?.pill_label, activity.pill),
      authorName: activity.from ? `From ${newsFromNow(feed?.from_label, activity.from)}` : null,
    };
  },
  meta: (id) => getNewsItem(id).then((n) => ({ title: n.title, description: n.body })),
};

const NEWS_CONNECTOR_LABELS: Record<string, string> = {
  "wix-cms": "Wix blog feed",
};

/** Which of a feed's fields each single setting's field stands for in its box. */
const FEED_FIELD: Readonly<Record<string, keyof Omit<NewsFeed, "id" | "feed_url">>> = {
  [LEGACY_KEYS.connector]: "connector",
  [LEGACY_KEYS.source_url]: "source_url",
  [LEGACY_KEYS.from_label]: "from_label",
  [LEGACY_KEYS.pill_label]: "pill_label",
};

/**
 * The form one feed's box reads and writes: the single settings' keys, so its
 * fields look, check their length and carry their "?" exactly as the one feed
 * did, but each reads and writes this feed in the list.
 */
function feedForm(f: FormApi, feed: NewsFeed, change: (patch: Partial<NewsFeed>) => void): FormApi {
  return {
    ...f,
    value: (k) => (FEED_FIELD[k] ? feed[FEED_FIELD[k]] : f.value(k)),
    set: (k, v) => (FEED_FIELD[k] ? change({ [FEED_FIELD[k]]: v }) : f.set(k, v)),
    fallback: (k) => (FEED_FIELD[k] ? undefined : f.fallback(k)),
  };
}

const blankFeed = (id: string): NewsFeed => ({ id, connector: "", source_url: "", feed_url: "", from_label: "", pill_label: "" });

/**
 * News Sync's panel: where the posts come from, and how they read on the feed,
 * one box per feed. Its posts are News items of their own, so it needs nothing
 * else switched on (2026-11-18).
 *
 * A hub set up before several feeds has its one feed in the single settings:
 * it shows as Feed 1, and the first change writes the lists and empties those
 * (./feeds.ts). A hub with no feed shows an empty Feed 1, as the panel always
 * showed its fields.
 */
function NewsSyncPanel({ f }: { f: FormApi }) {
  const stored = newsFeeds((k) => f.value(k));
  const feeds = stored.length > 0 ? stored : [blankFeed(LEGACY_FEED_ID)];
  // The feeds as of the latest render: a test that answers later changes those, not the ones it started from.
  const latest = useRef(feeds);
  latest.current = feeds;
  // Which feeds are unfolded (./feedAccordion.ts): the only one, or none of several, to start.
  const [open, setOpen] = useState(() => initialOpen(feeds.map((x) => x.id)));
  // A feed with a problem unfolds by itself, each time its problems change; closing it then sticks.
  const problems = feeds.map((x) => (feedProblem(x) ? x.id : "")).join(",");
  useEffect(() => {
    setOpen((o) => withProblemsOpen(o, latest.current));
  }, [problems]);

  const save = (next: NewsFeed[]) => {
    const { sources, labels } = feedSettingValues(next);
    f.set(NEWS_FEEDS_KEY, sources);
    f.set(NEWS_FEED_LABELS_KEY, labels);
    for (const k of Object.values(LEGACY_KEYS)) if (f.value(k) !== "") f.set(k, "");
  };
  const change = (id: string, patch: Partial<NewsFeed>) =>
    save(latest.current.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const remove = (id: string) => save(latest.current.filter((x) => x.id !== id));
  const add = () => {
    const id = newFeedId(latest.current.map((x) => x.id));
    save([...latest.current, blankFeed(id)]);
    setOpen((o) => withAdded(o, id));
  };
  // The feed a test found, kept only while the address is still the one tested.
  const found = (id: string, address: string, feedUrl: string) => {
    const now = latest.current.find((x) => x.id === id);
    if (now && now.source_url.trim() === address && now.feed_url !== feedUrl) change(id, { feed_url: feedUrl });
  };

  return (
    <div className="news-sync-feeds">
      <div>
        <div className="settings-field-label-row">
          <span className="form-label settings-field-label">Feeds</span>
          <HelpButton k={NEWS_FEEDS_KEY} label="Feeds" />
        </div>
        <p className="form-hint">
          Each feed is read on its own, so one that stops working does not stop the others. Each post shows the From
          and Pill labels of the feed it came from. <HelpButton k={NEWS_FEED_LABELS_KEY} label="Feed labels" />
        </p>
      </div>
      {feeds.map((feed, i) => (
        <FeedBox
          key={feed.id}
          f={f}
          feed={feed}
          number={i + 1}
          open={open.has(feed.id)}
          onToggle={() => setOpen((o) => toggled(o, feed.id))}
          removable={feeds.length > 1 || stored.length > 0}
          onChange={(patch) => change(feed.id, patch)}
          onRemove={() => remove(feed.id)}
          onFound={(address, feedUrl) => found(feed.id, address, feedUrl)}
        />
      ))}
      <div>
        <Button size="sm" disabled={f.disabled || feeds.length >= NEWS_FEEDS_MAX} onClick={add}>
          Add feed
        </Button>
        {feeds.length >= NEWS_FEEDS_MAX && <p className="form-hint">A hub can have up to {NEWS_FEEDS_MAX} feeds.</p>}
      </div>
    </div>
  );
}

type TestState =
  | { kind: "idle" }
  | { kind: "testing"; address: string }
  | { kind: "found"; address: string; text: string }
  | { kind: "error"; address: string; text: string };

/**
 * One feed's box: its four fields, the feed found from its address ("Using
 * …"), Test feed, and Remove. The same test runs when the address field is
 * left with a new address, so the feed is found before Save (2026-12-01).
 */
function FeedBox({
  f,
  feed,
  number,
  open,
  onToggle,
  removable,
  onChange,
  onRemove,
  onFound,
}: {
  f: FormApi;
  feed: NewsFeed;
  number: number;
  /** Unfolded (the panel decides, ./feedAccordion.ts). */
  open: boolean;
  onToggle: () => void;
  removable: boolean;
  onChange: (patch: Partial<NewsFeed>) => void;
  onRemove: () => void;
  onFound: (address: string, feedUrl: string) => void;
}) {
  const space = useSpace();
  const [test, setTest] = useState<TestState>({ kind: "idle" });
  // A new address forgets the feed found from the old one.
  const ff = feedForm(f, feed, (patch) => onChange("source_url" in patch ? { ...patch, feed_url: "" } : patch));
  const address = feed.source_url.trim();
  const canTest = !!feed.connector && !!address && !f.disabled;

  const run = async () => {
    if (!canTest) return;
    setTest({ kind: "testing", address });
    try {
      const r = await testNewsFeed(feed.connector, address);
      onFound(address, r.feed_url);
      const posts = `${r.count} post${r.count === 1 ? "" : "s"}`;
      setTest({ kind: "found", address, text: r.newest ? `Found ${posts}, newest: ${r.newest.title}` : `Found ${posts}.` });
    } catch (err) {
      setTest({ kind: "error", address, text: err instanceof Error ? err.message : "Could not test the feed." });
    }
  };
  // Left with an address not tested yet: test it.
  const onLeave = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    if (canTest && !feed.feed_url && !(test.kind !== "idle" && test.address === address)) void run();
  };
  const shown = test.kind !== "idle" && test.address === address ? test : null;
  const hint = feedHint(feed);
  const headId = useId();
  const bodyId = `${headId}-body`;

  return (
    <section className={`news-sync-feed${open ? " is-open" : ""}`} aria-labelledby={headId}>
      <button
        type="button"
        id={headId}
        className="news-sync-feed-head"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle}
      >
        <span className="news-sync-feed-title">
          <span className="news-sync-feed-number">Feed {number}</span>
          <span className="news-sync-feed-name">{feedTitle(feed)}</span>
        </span>
        {hint && (
          <span className={`news-sync-feed-hint${hint.problem ? " is-problem" : ""}`}>{hint.text}</span>
        )}
        <svg className="news-sync-feed-chevron" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M3.5 5.5L7 9L10.5 5.5" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        </svg>
      </button>
      {/* Folded, not unmounted: a test's answer stays with its feed. */}
      <div id={bodyId} className="news-sync-feed-body" hidden={!open}>
      <ChoiceField f={ff} k={LEGACY_KEYS.connector} label="Kind of feed" labels={NEWS_CONNECTOR_LABELS} emptyLabel="Not set up" />
      <div className="news-sync-feed-address" onBlur={onLeave}>
        <UrlField
          f={ff}
          k={LEGACY_KEYS.source_url}
          label="Feed address"
          hint="Paste your site's news or blog page. We'll find its feed. The kind of feed and this must both be set for it to run."
        />
        {feed.feed_url && feed.feed_url !== address && (
          <p className="form-hint news-sync-feed-using">
            Using <span className="news-sync-feed-url">{feed.feed_url}</span>
          </p>
        )}
        <div className="news-sync-feed-test">
          <Button size="sm" disabled={!canTest || shown?.kind === "testing"} onClick={() => void run()}>
            {shown?.kind === "testing" ? "Testing…" : "Test feed"}
          </Button>
          {shown?.kind === "found" && (
            <span className="form-hint" role="status">
              {shown.text}
            </span>
          )}
          {shown?.kind === "error" && (
            <span className="form-hint news-sync-feed-error" role="alert">
              {shown.text}
            </span>
          )}
        </div>
      </div>
      <TextField
        f={ff}
        k={LEGACY_KEYS.from_label}
        label="From label"
        placeholder={newsFromLabel(null, space.placeName)}
        hint={'Shown on each post from this feed as "From …", so residents know where it came from. Applies to every post from this feed, including ones copied in earlier. Left empty, it reads as shown here.'}
      />
      <TextField
        f={ff}
        k={LEGACY_KEYS.pill_label}
        label="Pill label"
        placeholder={DEFAULT_NEWS_PILL}
        hint={'The tag on each post from this feed, and the name of its filter: "County news", "Government announcement". Applies to every post from this feed, including ones copied in earlier. Feeds with the same pill share one filter. Left empty, it reads "News". An admin can pin any post from its page.'}
      />
      {removable && (
        <div className="news-sync-feed-actions">
          <Button variant="ghost" size="sm" disabled={f.disabled} onClick={onRemove}>
            Remove Feed {number}
          </Button>
        </div>
      )}
      </div>
    </section>
  );
}

const newsUi: ProcessUi = {
  type: "civic.news",
  routes: [{ path: "/news/:id", element: <NewsItemPage /> }],
  feed: { news: newsKind },
  // Posts copied in from another site (2026-11-16), under the hub's own word
  // for them (each feed's pill label, 2026-11-18): one pill per distinct
  // label, two feeds with the same label sharing one (2026-12-01).
  feedFilter: {
    surface: "news",
    label: (space) => pillGroups(newsFeedLabels(space.setting))[0]!.label,
    pillClass: "news",
    // Feed 1's pill also shows the posts copied in before feeds had ids whose
    // cards Announcements builds (they carry no group: "-", NO_GROUP).
    groups: (space) =>
      pillGroups(newsFeedLabels(space.setting)).map((g) => ({
        label: g.label,
        groups: g.feeds.includes(LEGACY_FEED_ID) ? [...g.feeds, "-"] : g.feeds,
      })),
  },
  settingsPanel: (f) => <NewsSyncPanel f={f} />,
};

export default newsUi;
