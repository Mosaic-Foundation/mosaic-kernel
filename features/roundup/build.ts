// What a roundup says, and when one is due. Pure: no database, no clock of
// its own, so the tests can hold every rule.
//
// WHAT IT LISTS (plan of 2026-12-18, Adam; "Still open" Adam, 2026-12-31).
// Four parts, in this order:
//   1. Closing soon: open items whose deadline falls before the next roundup
//      (at most two weeks ahead), earliest first. What needs people now.
//   2. Still open: what people can still take part in (a vote, proposal,
//      project, word cloud, conversation) that isn't in part 1 or 3, newest
//      first, at most STILL_OPEN_MAX.
//   3. New: what opened in the period (a vote, proposal, project, word cloud,
//      conversation, event, announcement) and isn't already in part 1.
//   4. Results: what was decided in the period (a vote's results, a
//      conversation's outcome, a brief, a published meeting summary).
// A roundup is made when any part has something, Still open too (Adam,
// 2027-01-01: Make one now on a quiet week found nothing to list).
// From the hub's own public feed (the host's publicActivity, closingSoon and openItems):
// never sample content, never who took part, never anything not public. News
// synced from other sites is left out: it is the hub's neighbours' news, not
// something to take part in.
//
// WHEN. On the hub's chosen day (Thursday unless set), from 8 in the
// morning, hub time; weekly, every two weeks or monthly. A period with
// nothing in it makes no roundup, so a group never sees an empty one.

import type { ClosingSoonItem, OpenItem, PublicActivityItem } from "../../src/sdk/index.js";

export const INTERVAL_KEY = "plugin.roundup.interval";
export const DAY_KEY = "plugin.roundup.day";
export const OPENING_KEY = "plugin.roundup.opening";
export const PLACES_KEY = "plugin.roundup.places";

export const INTERVALS = ["weekly", "fortnightly", "monthly"] as const;
export type Interval = (typeof INTERVALS)[number];
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];

export const DEFAULT_INTERVAL: Interval = "weekly";
export const DEFAULT_DAY: Day = "thu";

/** The local hour a roundup is made, at the earliest. */
export const ROUNDUP_HOUR = 8;
/** Lines a part of the paste-ready text lists before "and N more". */
export const TEXT_SHOWN = 5;
/** Lines a part keeps at most (the page shows them all). */
export const KEPT = 30;

/** The most lines "Still open" keeps (Adam, 2026-12-31: "cap it"). */
export const STILL_OPEN_MAX = 10;
/** The process types "Still open" lists: things people take part in. */
export const STILL_OPEN_TYPES: readonly string[] = [
  "civic.vote",
  "civic.proposal",
  "civic.project",
  "civic.wordcloud",
  "civic.polis_deliberation",
];

/** Days between roundups, and the least gap the job allows before the next. */
const INTERVAL_DAYS: Record<Interval, { days: number; gap: number; words: string }> = {
  weekly: { days: 7, gap: 6, words: "this week" },
  fortnightly: { days: 14, gap: 13, words: "these two weeks" },
  monthly: { days: 28, gap: 27, words: "this month" },
};

/** Feed kinds that open something, and kinds that decide something. */
const OPENING_KINDS: ReadonlySet<string> = new Set([
  "vote-open",
  "proposal",
  "project-created",
  "wordcloud",
  "conversation",
  "event",
  "announcement",
  "announcement-author",
]);
const DECIDED_KINDS: ReadonlySet<string> = new Set(["vote-closed", "vote-results", "conversation-results", "brief", "meeting"]);
/**
 * What a line calls its item, by feed kind; any other kind keeps the feed's
 * own pill. Plain words for people outside the hub ("Vote", not "Vote open").
 */
const KIND_LABELS: Readonly<Record<string, string>> = {
  "vote-open": "Vote",
  proposal: "Proposal",
  "project-created": "Project",
  wordcloud: "Word cloud",
  conversation: "Conversation",
  event: "Event",
  announcement: "Announcement",
  "announcement-author": "Announcement",
  "vote-closed": "Vote results",
  "vote-results": "Vote results",
  "conversation-results": "Conversation outcome",
  brief: "Outcome",
  meeting: "Meeting summary",
};

/** The feed kinds a roundup reads. */
export const ROUNDUP_KINDS: ReadonlySet<string> = new Set([...OPENING_KINDS, ...DECIDED_KINDS]);

/**
 * How much older than its record an item may say it is and still count as
 * new (as the Fediverse feature rules, on its own): a meeting summary
 * written for an old meeting is the hub catching up, not news.
 */
export const BACKDATED_MS = 2 * 86_400_000;

export interface RoundupLine {
  title: string;
  /** What it is, in a word or two ("Vote", "Outcome"). */
  label: string;
  /** Its page on the hub, absolute. */
  url: string;
  /** When it closes or ends, ISO (closing soon only). */
  closes_at?: string;
}

export interface RoundupSections {
  closing: RoundupLine[];
  /** Missing on roundups made before 0.3.0. */
  open?: RoundupLine[];
  new: RoundupLine[];
  results: RoundupLine[];
}

export interface Issue {
  /** The hub's local date it was made: "2026-12-18". Also its page: /roundup/2026-12-18. */
  id: string;
  period_from: string;
  period_to: string;
  published_at: string;
  sections: RoundupSections;
  /** Places an admin ticked off as shared, by place key: when. */
  shared: Record<string, string>;
}

export function intervalOf(stored: string | null | undefined): Interval {
  const v = stored?.trim();
  return (INTERVALS as readonly string[]).includes(v ?? "") ? (v as Interval) : DEFAULT_INTERVAL;
}

export function dayOf(stored: string | null | undefined): Day {
  const v = stored?.trim();
  return (DAYS as readonly string[]).includes(v ?? "") ? (v as Day) : DEFAULT_DAY;
}

/** "this week", "these two weeks", "this month". */
export function periodWords(interval: Interval): string {
  return INTERVAL_DAYS[interval].words;
}

/** How far ahead "closing soon" looks: until the next roundup, at most two weeks. */
export function closingWindowMs(interval: Interval): number {
  return Math.min(INTERVAL_DAYS[interval].days, 14) * 86_400_000;
}

/** Where a new roundup's period starts: the last one's end, at most one interval back. */
export function periodStart(interval: Interval, now: Date, lastTo: string | null): string {
  const back = new Date(now.getTime() - INTERVAL_DAYS[interval].days * 86_400_000).toISOString();
  return lastTo && lastTo > back ? lastTo : back;
}

function localParts(now: Date, timeZone: string): { today: string; hour: number; weekday: Day } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { today: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), weekday: String(parts.weekday).slice(0, 3).toLowerCase() as Day };
}

/** The hub's local date at `now`: a roundup's id. */
export function localDay(now: Date, timeZone: string): string {
  return localParts(now, timeZone).today;
}

/**
 * Whether the job should look for a roundup at `now`: on the chosen day, at
 * or after ROUNDUP_HOUR, not yet looked at today, and at least the
 * interval's gap since the last roundup (`lastAt`, ISO). A day with nothing
 * to say is still a day looked at.
 */
export function roundupDue(
  opts: { interval: Interval; day: Day; timeZone: string; checkedDay: string | null; lastAt: string | null },
  now: Date,
): { due: boolean; today: string } {
  const { today, hour, weekday } = localParts(now, opts.timeZone);
  if (weekday !== opts.day || hour < ROUNDUP_HOUR || opts.checkedDay === today) return { due: false, today };
  if (opts.lastAt) {
    const gapMs = INTERVAL_DAYS[opts.interval].gap * 86_400_000 - 12 * 3_600_000;
    if (now.getTime() - Date.parse(opts.lastAt) < gapMs) return { due: false, today };
  }
  return { due: true, today };
}

function backdated(item: PublicActivityItem): boolean {
  const occurred = Date.parse(item.occurred_at);
  return Number.isFinite(occurred) && Date.parse(item.recorded_at) - occurred > BACKDATED_MS;
}

/**
 * A line's title as a reader wants it: without the kind's own word in front
 * (a meeting summary is titled "Meeting summary: 2026-12-03", and its pill
 * already says so), and a bare date written out ("Meeting on Dec 3, 2026").
 */
export function tidyTitle(title: string, label: string): string {
  let t = title.trim();
  const prefix = `${label}:`;
  if (t.toLowerCase().startsWith(prefix.toLowerCase())) t = t.slice(prefix.length).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (iso) {
    const day = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(
      new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))),
    );
    t = label === "Meeting summary" ? `Meeting on ${day}` : day;
  }
  return t || title.trim();
}

/** Every line's title tidied: for roundups saved before tidyTitle, as they are read. */
export function tidySections(s: RoundupSections): RoundupSections {
  const tidy = (lines: RoundupLine[]) => lines.map((l) => ({ ...l, title: tidyTitle(l.title, l.label) }));
  return { closing: tidy(s.closing), open: tidy(s.open ?? []), new: tidy(s.new), results: tidy(s.results) };
}

/**
 * The four parts from what happened in the period (`activity`, oldest
 * first as the host gives it), what closes soon and what is open. An item is
 * listed once: closing soon wins over new, new over still open; the newest
 * result of a process stands.
 */
export function buildSections(
  activity: readonly PublicActivityItem[],
  closing: readonly ClosingSoonItem[],
  open: readonly OpenItem[] = [],
): RoundupSections {
  const closingIds = new Set(closing.map((c) => c.process_id));
  const out: RoundupSections = {
    closing: closing.slice(0, KEPT).map((c) => ({ title: tidyTitle(c.title, c.type_label), label: c.type_label, url: c.url, closes_at: c.closes_at })),
    new: [],
    results: [],
  };
  const seenNew = new Set<string>();
  const seenResult = new Set<string>();
  for (const item of [...activity].reverse()) {
    if (backdated(item) || !item.title.trim()) continue;
    const label = KIND_LABELS[item.kind] ?? item.pill;
    const line: RoundupLine = { title: tidyTitle(item.title, label), label, url: item.url };
    if (OPENING_KINDS.has(item.kind)) {
      if (closingIds.has(item.process_id) || seenNew.has(item.process_id)) continue;
      seenNew.add(item.process_id);
      out.new.push(line);
    } else if (DECIDED_KINDS.has(item.kind)) {
      if (seenResult.has(item.process_id)) continue;
      seenResult.add(item.process_id);
      out.results.push(line);
    }
  }
  // Newest first was for "the newest stands"; a reader takes them in order.
  out.new = out.new.reverse().slice(-KEPT);
  out.results = out.results.reverse().slice(-KEPT);
  const stillOpen: RoundupLine[] = [];
  const seenOpen = new Set<string>();
  for (const o of open) {
    if (closingIds.has(o.process_id) || seenNew.has(o.process_id) || seenOpen.has(o.process_id) || !o.title.trim()) continue;
    seenOpen.add(o.process_id);
    stillOpen.push({ title: tidyTitle(o.title, o.type_label), label: o.type_label, url: o.url });
    if (stillOpen.length >= STILL_OPEN_MAX) break;
  }
  return { closing: out.closing, open: stillOpen, new: out.new, results: out.results };
}

export function isEmpty(s: RoundupSections): boolean {
  return s.closing.length === 0 && (s.open?.length ?? 0) === 0 && s.new.length === 0 && s.results.length === 0;
}

/** "Thu, Dec 24" in the hub's time zone. */
export function shortDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
}

/** "Dec 11 – Dec 18" in the hub's time zone. */
export function periodLabel(from: string, to: string, timeZone: string): string {
  const f = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" });
  return `${f.format(new Date(from))} – ${f.format(new Date(to))}`;
}

/** "2 closing soon, 4 still open, 5 new, 3 results": a link preview's description. */
export function countsLine(s: RoundupSections): string {
  const parts: string[] = [];
  if (s.closing.length) parts.push(`${s.closing.length} closing soon`);
  if (s.open?.length) parts.push(`${s.open.length} still open`);
  if (s.new.length) parts.push(`${s.new.length} new`);
  if (s.results.length) parts.push(s.results.length === 1 ? "1 result" : `${s.results.length} results`);
  return parts.join(", ");
}

/** A place to share the roundup: a Facebook group, a newsletter, a page. */
export interface Place {
  /** Stable for its ticks: from its name. */
  key: string;
  name: string;
  url: string | null;
}

function placeKey(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "place"
  );
}

/**
 * The places from the setting: one per line, "Name | link", or a name alone,
 * or a link alone (named by its address). Blank lines are skipped; a key
 * repeated keeps the first.
 */
export function parsePlaces(stored: string | null | undefined): Place[] {
  const out: Place[] = [];
  const seen = new Set<string>();
  for (const raw of (stored ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const link = line.match(/https?:\/\/\S+/)?.[0] ?? null;
    let name = line.replace(link ?? "", "").replace(/[|–—-]\s*$/, "").replace(/^\s*[|–—-]/, "").trim();
    if (!name && link) {
      try {
        const u = new URL(link);
        name = `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}`;
      } catch {
        name = link;
      }
    }
    const key = placeKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, name, url: link });
  }
  return out.slice(0, 50);
}

/** The opening line: the hub's own, else a plain one. */
export function openingLine(stored: string | null | undefined, hubName: string, interval: Interval): string {
  const own = stored?.trim();
  const name = /^the\s/i.test(hubName.trim()) ? hubName.trim() : `the ${hubName.trim()}`;
  return own || `Here's what's happening ${periodWords(interval)} on ${name}.`;
}

function partLines(lines: readonly RoundupLine[], timeZone: string, closing: boolean): string[] {
  const shown = lines.slice(0, TEXT_SHOWN).map((l) =>
    closing && l.closes_at ? `• ${l.title} (${l.label}, until ${shortDate(l.closes_at, timeZone)})` : `• ${l.label}: ${l.title}`,
  );
  const more = lines.length - shown.length;
  if (more > 0) shown.push(`• and ${more} more`);
  return shown;
}

/**
 * The text an admin pastes into a Facebook group or anywhere else: plain,
 * written as the hub, one link (the roundup's page, which previews well; a
 * post full of links shows only the first anyway), then the line that
 * joining is easy and the hub's address.
 */
export function shareText(opts: { sections: RoundupSections; opening: string; pageUrl: string; origin: string; timeZone: string }): string {
  const { sections: s } = opts;
  const blocks: string[] = [opts.opening];
  if (s.closing.length) blocks.push(["Closing soon", ...partLines(s.closing, opts.timeZone, true)].join("\n"));
  if (s.open?.length) blocks.push(["Still open", ...partLines(s.open, opts.timeZone, false)].join("\n"));
  if (s.new.length) blocks.push(["New", ...partLines(s.new, opts.timeZone, false)].join("\n"));
  if (s.results.length) blocks.push(["Results", ...partLines(s.results, opts.timeZone, false)].join("\n"));
  blocks.push(`See it all and have your say: ${opts.pageUrl}`);
  blocks.push(`Not a member yet? Joining is free and takes a minute: ${opts.origin.replace(/\/$/, "")}`);
  return blocks.join("\n\n");
}
