// civic.meeting_summary — the channel's videos alongside a page's meetings.
//
// WHY (2026-12-18, Adam): a summary written from the meeting's video must
// never depend on the government's minutes page. "Automatic" took meetings
// from the first source that listed any, so once Floyd's agendas page listed
// its meetings the YouTube channel was never read. A meeting the page showed
// with only an agenda, and no video link, then waited for minutes that may
// never come, while its recording sat on the channel (Dec 2026: nothing new
// on Floyd after Nov 17).
//
// Now, when a page source wins and a channel is set, the channel is read too:
//   - a page meeting with no video gets the channel's video from the same
//     day, when exactly one video that day fits it;
//   - a channel video on a day the page lists nothing becomes a meeting of
//     its own (recording only), so a page that lags or breaks hides nothing.
// The page's meetings keep their titles and documents; minutes still upgrade
// a summary when they appear. Pure: the job and the tests share it.
import type { MeetingEntry } from "../models.js";
import { canonicalYouTubeUrl } from "../identity.js";

/** True when the title contains any comma-separated needle. Empty list = no match. */
export function titleMatchesAny(title: string, list: string): boolean {
  const needles = (list ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (needles.length === 0) return false;
  const hay = title.toLowerCase();
  return needles.some((n) => hay.includes(n));
}

const STOP = new Set(["meeting", "the", "of", "and", "a", "county", "city", "town", "for"]);

/** The words of a title that say which meeting it is. */
function words(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w)),
  );
}

function shared(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const w of a) if (b.has(w)) n += 1;
  return n;
}

/**
 * The channel video for a page meeting on its day: the only one, or the one
 * whose title shares the most words with the meeting's when that is a clear
 * best. Null when none fits.
 */
function videoFor(entry: MeetingEntry, sameDay: MeetingEntry[]): MeetingEntry | null {
  if (sameDay.length === 0) return null;
  if (sameDay.length === 1) return sameDay[0];
  const mine = words(entry.meeting_title);
  const scored = sameDay
    .map((v) => ({ v, score: shared(mine, words(v.meeting_title)) }))
    .sort((a, b) => b.score - a.score);
  if (scored[0].score === 0 || scored[0].score === scored[1].score) return null;
  return scored[0].v;
}

/**
 * The page's meetings with the channel's videos added (see above).
 * `excludeTitles`: the hub's "Skip meetings whose title contains", applied to
 * the channel's videos too (the channel feed itself only applies the
 * include filter).
 */
export function addChannelVideos(
  pageEntries: readonly MeetingEntry[],
  channelEntries: readonly MeetingEntry[],
  excludeTitles = "",
): { entries: MeetingEntry[]; attached: number; added: number } {
  const videos = channelEntries.filter(
    (v) => v.source_video_url && !titleMatchesAny(v.meeting_title, excludeTitles),
  );
  const byDay = new Map<string, MeetingEntry[]>();
  for (const v of videos) {
    const list = byDay.get(v.meeting_date) ?? [];
    list.push(v);
    byDay.set(v.meeting_date, list);
  }
  // Videos a page meeting already links stay with it.
  const linked = new Set<string>();
  for (const e of pageEntries) {
    for (const u of [e.source_video_url, ...e.additional_video_urls]) if (u) linked.add(u);
  }
  const used = new Set<MeetingEntry>();
  let attached = 0;
  const entries = pageEntries.map((e) => {
    if (e.source_video_url) return e;
    const free = (byDay.get(e.meeting_date) ?? []).filter((v) => !used.has(v) && !linked.has(v.source_video_url!));
    const v = videoFor(e, free);
    if (!v) return e;
    used.add(v);
    attached += 1;
    return { ...e, source_video_url: v.source_video_url, additional_video_urls: v.additional_video_urls };
  });
  const pageDays = new Set(pageEntries.map((e) => e.meeting_date));
  let added = 0;
  for (const v of videos) {
    if (used.has(v) || linked.has(v.source_video_url!) || pageDays.has(v.meeting_date)) continue;
    entries.push(v);
    added += 1;
  }
  return { entries, attached, added };
}

/** Whether a video link starts part-way in (`t=` or `start=`), as a page's link to one item of a meeting does. */
function startsPartWay(url: string): boolean {
  try {
    const u = new URL(url.replace(/&amp;/g, "&"));
    return u.searchParams.has("t") || u.searchParams.has("start");
  } catch {
    return false;
  }
}

/**
 * A source's meetings with their YouTube links in the one form the transcript
 * service takes, and one meeting per recording a day.
 *
 * WHY (2026-12-24): Floyd's agendas list linked its Dec 15 Regular Meeting and
 * two public hearings held in it as /live/ links into the same stream
 * (`youtube.com/live/<id>?si=…&amp;t=16895`). The transcript service takes
 * only watch links, so all three waited a week. Once the links agree they are
 * one recording, which would be summarized three times: the meeting whose
 * link starts at the beginning keeps it, the items linked part-way into it are
 * left out, as are their documents. Pure: the job and the tests share it.
 */
export function oneEntryPerVideo(entries: readonly MeetingEntry[]): { entries: MeetingEntry[]; dropped: MeetingEntry[] } {
  const canon = (u: string | null) => (u ? canonicalYouTubeUrl(u.replace(/&amp;/g, "&")) ?? u : u);
  const keep = new Map<string, { entry: MeetingEntry; partWay: boolean }>();
  const out: Array<MeetingEntry | null> = [];
  const dropped: MeetingEntry[] = [];
  for (const e of entries) {
    const video = canon(e.source_video_url);
    const tidy: MeetingEntry = {
      ...e,
      source_video_url: video,
      additional_video_urls: e.additional_video_urls.map((u) => canon(u) ?? u),
    };
    if (!video) {
      out.push(tidy);
      continue;
    }
    const key = `${e.meeting_date}::${video}`;
    const partWay = e.source_video_url ? startsPartWay(e.source_video_url) : false;
    const held = keep.get(key);
    if (!held) {
      keep.set(key, { entry: tidy, partWay });
      out.push(tidy);
    } else if (held.partWay && !partWay) {
      // This one starts at the beginning: it is the meeting, the earlier an item of it.
      out[out.indexOf(held.entry)] = tidy;
      dropped.push(held.entry);
      keep.set(key, { entry: tidy, partWay });
    } else {
      dropped.push(tidy);
    }
  }
  return { entries: out.filter((e): e is MeetingEntry => e !== null), dropped };
}
