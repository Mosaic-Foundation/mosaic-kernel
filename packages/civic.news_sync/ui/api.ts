// News Sync's API client: one News item, for its page and its feed card.

import { apiRequest } from "@civic-social/plugin-sdk/ui";

/** GET /news/:id (./controller.ts). */
export interface NewsItem {
  id: string;
  type: "civic.news";
  title: string;
  body: string;
  /** "From …": who its source is, as copied in. */
  from: string | null;
  /** Its pill as copied in ("News"). */
  pill: string;
  /** The original, on the source's own site. */
  share_url: string | null;
  connector: string | null;
  /** The feed it came from; null on posts copied in before several feeds (Feed 1's). */
  feed: string | null;
  created_at: string;
  is_sample?: boolean;
}

export function getNewsItem(id: string): Promise<NewsItem> {
  return apiRequest("GET", `/news/${id}`);
}

/**
 * POST /admin/news-sync/test-feed (../testFeed.ts): find the feed from an
 * address and say what it holds. Reads only. Throws with the server's words
 * ("That address isn't a news feed. …") when there is none.
 */
export function testNewsFeed(
  connector: string,
  address: string,
): Promise<{ feed_url: string; count: number; newest: { title: string; published_at: string | null } | null }> {
  return apiRequest("POST", "/admin/news-sync/test-feed", { connector, address });
}
