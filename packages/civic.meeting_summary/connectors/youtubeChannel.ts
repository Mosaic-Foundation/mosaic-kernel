// YouTube channel connector.
//
// Discovers meetings from a government's YouTube channel feed instead of
// scraping its website.
//
// WHY THIS EXISTS
// The original connector (floydMinutes.ts) fetches a jurisdiction's
// agendas-and-minutes page and asks Claude to read the links out of it.
// That works right up until the jurisdiction redesigns the page. Floyd
// County moved theirs onto a client-rendered Wix component in 2026, and
// `fetch()` — which does not execute JavaScript — started returning a
// 551KB shell containing zero meeting links. Discovery kept "succeeding"
// with zero entries and the pipeline went quiet for weeks.
//
// A channel feed has none of that fragility:
//   - It is a documented, stable endpoint, not a page layout.
//   - It is plain XML. No JavaScript, no rendering, no headless browser.
//   - No API key, and no Claude call — the meeting date is in the title,
//     so discovery costs one HTTP GET instead of a model invocation.
//   - Auto-captions give us a transcript for the summarization leg, which
//     is the source that actually records what happened in the room.
//
// The trade-off is that a channel carries no minutes PDF. That is fine:
// the pipeline already summarizes transcript-first (source_type
// "recording"), and the cron's existing upgrade pass re-summarizes from
// minutes if an HTML connector later finds them for the same date.
//
// LIMITS, STATED PLAINLY
//   - The feed returns only the ~15 most recent videos. Ample for a daily
//     cron against a body that meets twice a month; backfilling older
//     meetings needs the YouTube Data API (YOUTUBE_API_KEY).
//   - A channel carries more than one body's meetings (Floyd's also hosts
//     EMS Board recordings), so `title_filter` is how an operator narrows
//     it to the meetings they publish summaries for.

import * as cheerio from "cheerio";
import type {
  CallClaudeFn,
  FetchHtmlFn,
  FetchXmlFn,
  MeetingEntry,
  MeetingSourceConnector,
  MeetingSummaryConfig,
} from "../models.js";

const FEED_BASE = "https://www.youtube.com/feeds/videos.xml";
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;

/** Build the Atom feed URL for a channel id. Exported for the diagnostic script. */
export function channelFeedUrl(channelId: string): string {
  const u = new URL(FEED_BASE);
  u.searchParams.set("channel_id", channelId);
  return u.toString();
}

export function isValidChannelId(channelId: string): boolean {
  return CHANNEL_ID_PATTERN.test(channelId.trim());
}

/**
 * What an admin typed in the channel setting, read without any network:
 * the channel id itself, or the channel page to look the id up on.
 *
 *   UC6jR-uhpD99znuuMZuCfRDg                              → id
 *   https://www.youtube.com/channel/UC6jR-uhpD99znuuMZuCfRDg → id
 *   https://www.youtube.com/@CityofVallejo, @CityofVallejo,
 *   youtube.com/c/Name, youtube.com/user/Name             → page
 *
 * Anything else is null: not a YouTube channel.
 */
export function parseChannelSetting(
  raw: string,
): { kind: "id"; id: string } | { kind: "page"; url: string } | null {
  const value = raw.trim();
  if (!value) return null;
  if (isValidChannelId(value)) return { kind: "id", id: value };
  if (/^@[\w.-]{3,100}$/.test(value)) {
    return { kind: "page", url: `https://www.youtube.com/${value}` };
  }

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  if (host !== "youtube.com") return null;

  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] === "channel" && parts[1] && isValidChannelId(parts[1])) {
    return { kind: "id", id: parts[1] };
  }
  if (parts[0]?.startsWith("@") && parts[0].length > 1) {
    return { kind: "page", url: `https://www.youtube.com/${parts[0]}` };
  }
  if ((parts[0] === "c" || parts[0] === "user") && parts[1]) {
    return { kind: "page", url: `https://www.youtube.com/${parts[0]}/${parts[1]}` };
  }
  return null;
}

/**
 * The channel id a channel page names for itself. The page's canonical
 * link is the channel's own address (/channel/UC…); the page data repeats
 * it as "externalId". Null when neither is there.
 */
export function channelIdFromPage(html: string): string | null {
  const patterns = [
    /<link[^>]+rel="canonical"[^>]+href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"/,
    /"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/,
    /<meta[^>]+itemprop="identifier"[^>]+content="(UC[A-Za-z0-9_-]{22})"/,
  ];
  for (const re of patterns) {
    const m = re.exec(html);
    if (m) return m[1];
  }
  return null;
}

/**
 * The channel id for the setting as typed: the id itself, an id read out of
 * a /channel/ link, or one looked up on the channel's page for an @handle
 * link. Throws an error naming the setting when none can be had.
 */
export async function resolveChannelId(raw: string, fetchHtml: FetchHtmlFn): Promise<string> {
  const parsed = parseChannelSetting(raw);
  if (!parsed) {
    throw new Error(
      `plugin.meeting_summary.youtube_channel_id="${raw.trim()}" is not a YouTube channel. ` +
        `Paste the channel's link (such as https://www.youtube.com/@CityName) or its id, ` +
        `which starts with "UC".`,
    );
  }
  if (parsed.kind === "id") return parsed.id;

  const html = await fetchHtml(parsed.url);
  const id = channelIdFromPage(html);
  if (!id) {
    throw new Error(
      `plugin.meeting_summary.youtube_channel_id: the page ${parsed.url} did not name a channel id. ` +
        `Check the link opens the channel, or paste the channel's id, which starts with "UC".`,
    );
  }
  console.log(`[meeting-summary] channel ${parsed.url} is ${id}`);
  return id;
}

/** One video as it appears in the channel feed, before grouping. */
export interface FeedVideo {
  video_id: string;
  title: string;
  /** ISO 8601 timestamp the video was published to the channel. */
  published: string;
  /** Position in the feed document (0 = first/newest). */
  feed_index: number;
}

/**
 * Parse a YouTube channel Atom feed into videos, newest first.
 *
 * Malformed entries are skipped rather than throwing — one bad row must
 * not cost us the whole run. A feed that yields zero videos is NOT
 * treated as an error here; the cron's discovery guard decides what an
 * empty result means (see handleRunMeetingSummary).
 */
export function parseChannelFeed(rawXml: string): FeedVideo[] {
  const $ = cheerio.load(rawXml, { xmlMode: true });
  const videos: FeedVideo[] = [];

  $("entry").each((i, el) => {
    const $entry = $(el);
    const videoId = ($entry.find("yt\\:videoId").first().text() ?? "").trim();
    const title = ($entry.find("title").first().text() ?? "").trim();
    const published = ($entry.find("published").first().text() ?? "").trim();

    if (!VIDEO_ID_PATTERN.test(videoId)) return;
    if (title.length === 0) return;

    videos.push({
      video_id: videoId,
      title: decodeEntities(title),
      published,
      feed_index: i,
    });
  });

  return videos;
}

/** A date found in a video title: the ISO date and where it sits in the title. */
interface TitleDate {
  iso: string;
  index: number;
  length: number;
}

const MONTH_NAME = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";

/**
 * The date forms a meeting title carries, tried in order. Each returns the
 * ISO date for its match, or null when the numbers are not a real date.
 */
const TITLE_DATE_FORMS: ReadonlyArray<{ re: RegExp; iso: (m: RegExpExecArray) => string | null }> = [
  // MM/DD/YYYY (also M/D/YYYY)
  { re: /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/, iso: (m) => isoDate(+m[3], +m[1], +m[2]) },
  // YYYY-MM-DD
  { re: /\b(\d{4})-(\d{2})-(\d{2})\b/, iso: (m) => isoDate(+m[1], +m[2], +m[3]) },
  // MM-DD-YYYY (also M-D-YYYY): Vallejo's "City Council Regular Meeting - 12-08-2026"
  { re: /\b(\d{1,2})-(\d{1,2})-(\d{4})\b/, iso: (m) => isoDate(+m[3], +m[1], +m[2]) },
  // "August 11, 2026" / "Aug 11 2026"
  {
    re: new RegExp(`\\b${MONTH_NAME}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "i"),
    iso: (m) => {
      const month = MONTHS[m[1].toLowerCase().slice(0, 3)];
      return month ? isoDate(+m[3], month, +m[2]) : null;
    },
  },
  // "21 October 2026": Longmont's "City Council Joint Meeting ... - 21 October 2026"
  {
    re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_NAME},?\\s+(\\d{4})\\b`, "i"),
    iso: (m) => {
      const month = MONTHS[m[2].toLowerCase().slice(0, 3)];
      return month ? isoDate(+m[3], month, +m[1]) : null;
    },
  },
];

/** The first date in a title that carries an explicit year, or null. */
function findTitleDate(title: string): TitleDate | null {
  for (const form of TITLE_DATE_FORMS) {
    const m = form.re.exec(title);
    if (!m) continue;
    const iso = form.iso(m);
    if (iso) return { iso, index: m.index, length: m[0].length };
  }
  return null;
}

/**
 * Extract the meeting's own date from the video title.
 *
 * The title is the authoritative source, not the publish timestamp: a
 * meeting recorded on the 23rd is routinely uploaded on the 24th, and
 * dating the summary by upload time would misfile it.
 *
 * Recognized forms:
 *   "... Regular Meeting 08/11/2026"        → 2026-08-11
 *   "... Meeting 2026-08-11"                → 2026-08-11
 *   "... Regular Meeting - 12-08-2026"      → 2026-12-08
 *   "... Meeting August 11, 2026"           → 2026-08-11
 *   "... Joint Meeting - 21 October 2026"   → 2026-10-21
 *
 * Returns null when no date carrying an explicit year can be read; the
 * caller then falls back to the publish date.
 */
export function parseMeetingDateFromTitle(title: string): string | null {
  return findTitleDate(title)?.iso ?? null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function isoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (year < 1900 || year > 2200) return null;
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

/**
 * Strip the date and any multi-part marker out of a video title to get a
 * stable meeting name.
 *
 *   "Floyd County BOS Meeting 04/14/2026 - 3"                     → "Floyd County BOS Meeting"
 *   "Floyd County Board of Supervisors Regular Meeting 2 12/15/2026"
 *                                       → "Floyd County Board of Supervisors Regular Meeting"
 *   "City Council Regular Meeting - 12-08-2026 - City of Vallejo" → "City Council Regular Meeting"
 *
 * When the date follows the meeting's name, the name is what comes before
 * it: whatever a channel appends after the date (a part number, its own
 * name) is not part of the meeting's name.
 *
 * The result is both the display title and (slugified) half of the dedupe
 * key, so it must not vary between the parts of one meeting.
 */
export function cleanMeetingTitle(title: string): string {
  const date = findTitleDate(title);
  if (date) {
    const before = title.slice(0, date.index);
    title = tidyTitle(before) ? before : title.slice(date.index + date.length);
  }
  return tidyTitle(
    title
      // trailing part markers: "- 2", "-2", "Part 2", "(2)"
      .replace(/[\s\-–—]*\bpart\s*\d+\b/gi, " ")
      .replace(/[\s]*[-–—][\s]*\d+\s*$/g, " ")
      .replace(/\(\s*\d+\s*\)\s*$/g, " ")
      // a part number right after the meeting's own word, before the date:
      // Floyd's "Board of Supervisors Regular Meeting 2 12/15/2026" is part 2
      // of "Regular Meeting 12/15/2026" (2026-12-24)
      .replace(/\b(meeting|session|workshop|hearing)\s*#?\s*\d{1,2}\s*$/gi, "$1"),
  );
}

/** Collapse spaces and trim the separators a title's pieces leave behind. */
function tidyTitle(s: string): string {
  return s
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–—:,|]+|[\s\-–—:,|]+$/g, "")
    .trim();
}

/**
 * Does this title belong to a body we publish summaries for?
 *
 * `filter` is a comma-separated list of case-insensitive substrings; a
 * title matching ANY of them is kept. An empty filter keeps everything,
 * which is the right default for a channel dedicated to one body.
 */
export function matchesTitleFilter(title: string, filter: string): boolean {
  const needles = (filter ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
  if (needles.length === 0) return true;
  const haystack = title.toLowerCase();
  return needles.some((n) => haystack.includes(n));
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function watchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

/**
 * Collapse feed videos into one MeetingEntry per meeting.
 *
 * A single meeting routinely spans several uploads — a stream drops and
 * restarts, or a long session is posted in parts. They share a date and a
 * cleaned title, so that pair is the grouping key. Within a group the
 * earliest upload is the primary recording (the one we transcribe) and
 * the rest become additional_video_urls.
 *
 * Exported separately from discover() so it can be tested against a
 * captured feed without any network.
 */
export function groupVideosIntoMeetings(
  videos: FeedVideo[],
  opts: { channel_id: string; title_filter: string },
): MeetingEntry[] {
  const groups = new Map<string, { title: string; date: string; videos: FeedVideo[] }>();

  for (const v of videos) {
    if (!matchesTitleFilter(v.title, opts.title_filter)) continue;

    const fromTitle = parseMeetingDateFromTitle(v.title);
    // Fall back to the publish date only when the title carries none.
    const date = fromTitle ?? (v.published ? v.published.slice(0, 10) : null);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    const title = cleanMeetingTitle(v.title) || v.title;
    const key = `${date}::${slug(title)}`;
    const existing = groups.get(key);
    if (existing) {
      existing.videos.push(v);
    } else {
      groups.set(key, { title, date, videos: [v] });
    }
  }

  const entries: MeetingEntry[] = [];
  for (const [key, g] of groups) {
    // Earliest upload first. The feed is newest-first, so when two parts
    // share a publish timestamp the one appearing LATER in the feed was
    // uploaded first — hence the descending feed_index tiebreak.
    const ordered = [...g.videos].sort((a, b) => {
      const t = a.published.localeCompare(b.published);
      if (t !== 0) return t;
      return b.feed_index - a.feed_index;
    });

    entries.push({
      meeting_title: g.title,
      meeting_date: g.date,
      source_minutes_url: null,
      source_agenda_url: null,
      source_video_url: watchUrl(ordered[0].video_id),
      additional_video_urls: ordered.slice(1).map((v) => watchUrl(v.video_id)),
      // Keyed on the meeting, not the video: a re-upload of the same
      // meeting must not read as a new meeting. Carries the channel so
      // two bodies on different channels can never collide.
      source_id: `youtube:${opts.channel_id}:${key}`,
    });
  }

  return entries;
}

export const youtubeChannelConnector: MeetingSourceConnector = {
  id: "youtube-channel",
  description:
    "A government's YouTube channel feed. Discovers meetings from video titles " +
    "(date included) and uses the auto-transcript as the summarization source. " +
    "No scraping, no JavaScript rendering, no API key.",

  async discover(
    cfg: MeetingSummaryConfig,
    deps: { fetchHtml: FetchHtmlFn; fetchXml: FetchXmlFn; callClaude: CallClaudeFn },
  ): Promise<MeetingEntry[]> {
    const configured = (cfg.channel_id ?? "").trim();
    if (!configured) {
      throw new Error(
        "plugin.meeting_summary.youtube_channel_id must be set for the youtube-channel connector " +
          "(the channel's link or its UC… id).",
      );
    }
    const channelId = await resolveChannelId(configured, deps.fetchHtml);

    const feedUrl = channelFeedUrl(channelId);
    const xml = await deps.fetchXml(feedUrl);
    const videos = parseChannelFeed(xml);
    console.log(
      `[meeting-summary] channel feed ${channelId}: ${videos.length} video(s) in feed`,
    );

    const filter = (cfg.title_filter ?? "").trim();
    const entries = groupVideosIntoMeetings(videos, {
      channel_id: channelId,
      title_filter: filter,
    });
    console.log(
      `[meeting-summary] grouped into ${entries.length} meeting(s)` +
        (filter ? ` matching title filter "${filter}"` : " (no title filter)"),
    );

    // A channel that returned videos but no meetings after filtering is a
    // misconfiguration worth naming, not a quiet zero.
    if (videos.length > 0 && entries.length === 0) {
      console.warn(
        `[meeting-summary] channel feed had ${videos.length} video(s) but none ` +
          `matched plugin.meeting_summary.title_filter="${filter}". Check the filter against the ` +
          `channel's actual video titles.`,
      );
    }

    return entries;
  },
};
