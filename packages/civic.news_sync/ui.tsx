// civic.news's UI module: a post News Sync copied in from another site
// (manifest: ./manifest.ts). Its card opens the original; its page is its own
// (./ui/), built from the SDK's UI entry alone, and loads when first opened.
// Its filter pills above the feed, its card's pill and "From" line, and its
// panel on the Plugins page are its own too (kernel step 3, Nov 19).
//
// A hub may have several feeds (2026-12-01, ./feeds.ts): a post shows its own
// feed's labels as they are now, the feed has one filter pill per distinct
// pill label, and the panel lists the feeds as Feed 1, Feed 2, ...

import { lazy } from "react";
import {
  Button,
  ChoiceField,
  Fieldset,
  HelpButton,
  TextField,
  UrlField,
  spaceNow,
  useSpace,
  type FeedKindUi,
  type FormApi,
  type ProcessUi,
} from "@civic-social/plugin-sdk/ui";
import { getNewsItem } from "./ui/api";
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
const FEED_FIELD: Readonly<Record<string, keyof Omit<NewsFeed, "id">>> = {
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

const blankFeed = (id: string): NewsFeed => ({ id, connector: "", source_url: "", from_label: "", pill_label: "" });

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
  const space = useSpace();
  const stored = newsFeeds((k) => f.value(k));
  const feeds = stored.length > 0 ? stored : [blankFeed(LEGACY_FEED_ID)];

  const save = (next: NewsFeed[]) => {
    const { sources, labels } = feedSettingValues(next);
    f.set(NEWS_FEEDS_KEY, sources);
    f.set(NEWS_FEED_LABELS_KEY, labels);
    for (const k of Object.values(LEGACY_KEYS)) if (f.value(k) !== "") f.set(k, "");
  };
  const change = (id: string, patch: Partial<NewsFeed>) => save(feeds.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const remove = (id: string) => save(feeds.filter((x) => x.id !== id));
  const add = () => save([...feeds, blankFeed(newFeedId(feeds.map((x) => x.id)))]);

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
      {feeds.map((feed, i) => {
        const ff = feedForm(f, feed, (patch) => change(feed.id, patch));
        return (
          <Fieldset key={feed.id} legend={`Feed ${i + 1}`} className="news-sync-feed">
            <ChoiceField
              f={ff}
              k={LEGACY_KEYS.connector}
              label="Kind of feed"
              labels={NEWS_CONNECTOR_LABELS}
              emptyLabel="Not set up"
            />
            <UrlField f={ff} k={LEGACY_KEYS.source_url} label="Feed address" hint="Both must be set for this feed to run." />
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
            {(feeds.length > 1 || stored.length > 0) && (
              <div className="news-sync-feed-actions">
                <Button variant="ghost" size="sm" disabled={f.disabled} onClick={() => remove(feed.id)}>
                  Remove Feed {i + 1}
                </Button>
              </div>
            )}
          </Fieldset>
        );
      })}
      <div>
        <Button size="sm" disabled={f.disabled || feeds.length >= NEWS_FEEDS_MAX} onClick={add}>
          Add feed
        </Button>
        {feeds.length >= NEWS_FEEDS_MAX && <p className="form-hint">A hub can have up to {NEWS_FEEDS_MAX} feeds.</p>}
      </div>
    </div>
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
    groups: (space) => pillGroups(newsFeedLabels(space.setting)).map((g) => ({ label: g.label, groups: g.feeds })),
  },
  settingsPanel: (f) => <NewsSyncPanel f={f} />,
};

export default newsUi;
