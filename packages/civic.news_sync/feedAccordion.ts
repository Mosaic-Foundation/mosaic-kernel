// The Plugins panel's feeds as an accordion (2026-12-02): each feed folds to a
// header ("Feed 2 · Floyd Schools") so several feeds don't mean a long scroll.
// Pure: the panel (./ui.tsx) draws what these decide, and
// tests/unit/newsSyncAccordion.test.ts checks them.
//
//   - one feed: it starts open; two or more: all start closed;
//   - a feed just added opens, and the others stay as they are;
//   - a feed with a problem (an address and no kind, a kind and no address,
//     an address that isn't http(s), a label too long) opens by itself.

import { FROM_LABEL_MAX, PILL_LABEL_MAX, type NewsFeed } from "./feeds.js";

/** The host of an http(s) address, or null. */
function hostOf(address: string): string | null {
  try {
    const u = new URL(address.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.host : null;
  } catch {
    return null;
  }
}

/** What a feed's header calls it, after "Feed N": its From label, else its pill, else its site, else "New feed". */
export function feedTitle(feed: NewsFeed): string {
  return feed.from_label.trim() || feed.pill_label.trim() || hostOf(feed.source_url) || "New feed";
}

/** What is wrong with a feed as it stands in the form, in a few words, or null. */
export function feedProblem(feed: NewsFeed): string | null {
  const address = feed.source_url.trim();
  if (address && !hostOf(address)) return "The address must start with https://";
  if (address && !feed.connector.trim()) return "Choose the kind of feed";
  if (feed.connector.trim() && !address) return "Add the feed's address";
  if (feed.from_label.trim().length > FROM_LABEL_MAX) return `The From label is longer than ${FROM_LABEL_MAX} characters`;
  if (feed.pill_label.trim().length > PILL_LABEL_MAX) return `The Pill label is longer than ${PILL_LABEL_MAX} characters`;
  return null;
}

/**
 * The small line beside the title: its problem, else the feed it reads
 * ("Using www.floydcova.gov"), else its site when the title doesn't already
 * name it, else nothing.
 */
export function feedHint(feed: NewsFeed): { text: string; problem: boolean } | null {
  const problem = feedProblem(feed);
  if (problem) return { text: problem, problem: true };
  const using = hostOf(feed.feed_url);
  if (using) return { text: `Using ${using}`, problem: false };
  const site = hostOf(feed.source_url);
  if (site && site !== feedTitle(feed)) return { text: site, problem: false };
  return null;
}

/** Which feeds start open: the only one, or none of several. */
export function initialOpen(ids: readonly string[]): ReadonlySet<string> {
  return new Set(ids.length === 1 ? ids : []);
}

/** One feed opened or closed. */
export function toggled(open: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(open);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** A feed just added opens; the others keep their state. */
export function withAdded(open: ReadonlySet<string>, id: string): ReadonlySet<string> {
  return new Set([...open, id]);
}

/**
 * The open feeds plus every feed with a problem, so a mistake is never folded
 * away. The same set when nothing changes (no re-render).
 */
export function withProblemsOpen(open: ReadonlySet<string>, feeds: readonly NewsFeed[]): ReadonlySet<string> {
  const add = feeds.filter((f) => !open.has(f.id) && feedProblem(f)).map((f) => f.id);
  return add.length === 0 ? open : new Set([...open, ...add]);
}
