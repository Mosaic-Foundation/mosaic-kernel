// civic.meeting_summary — transcript text as search reads it: pure, no
// imports, so the server (./transcripts.ts) and the page (./ui/) search the
// same way.

/** A caption line: seconds into the recording, and what was said. */
export interface TranscriptLine {
  start: number;
  text: string;
}

/** Longest search phrase taken; longer is trimmed, not refused. */
export const MAX_QUERY_LENGTH = 100;

/** One place a phrase was said. */
export interface TranscriptMatch {
  /** The caption line's index. */
  index: number;
  /** Seconds into the recording. */
  start: number;
  /** The line, with the next one when the phrase runs into it. */
  text: string;
}

/**
 * Text as search compares it: lower case, words only, one space between.
 * Captions break lines mid-sentence and carry stray punctuation ("data
 * center," / ">> data"), so both the phrase and the lines go through this.
 */
export function normalizeForSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The phrase as searched: normalized and capped. Empty means "no search". */
export function searchPhrase(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return normalizeForSearch(raw.slice(0, MAX_QUERY_LENGTH));
}

/** Clean caption lines: a finite, non-negative whole-second start and some text. */
export function cleanSegments(segments: readonly TranscriptLine[]): TranscriptLine[] {
  const out: TranscriptLine[] = [];
  for (const s of segments) {
    if (!s || typeof s.text !== "string" || typeof s.start !== "number" || !Number.isFinite(s.start)) continue;
    const text = s.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    out.push({ start: Math.max(0, Math.floor(s.start)), text });
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

/** The whole transcript as one normalized string, what the cross-meeting search scans. */
export function fullTextOf(segments: readonly TranscriptLine[]): string {
  return normalizeForSearch(segments.map((s) => s.text).join(" "));
}

/**
 * Every caption line where `phrase` begins. A phrase may run across a line
 * break ("…the data" / "center on Route 8…"), so each line is read with the
 * next one, and a match counts for the line it starts in (never twice).
 * `phrase` must already be normalized (searchPhrase).
 */
export function findMatches(
  segments: readonly TranscriptLine[],
  phrase: string,
  limit = Infinity,
): TranscriptMatch[] {
  if (!phrase) return [];
  const norm = segments.map((s) => normalizeForSearch(s.text));
  const out: TranscriptMatch[] = [];
  for (let i = 0; i < segments.length && out.length < limit; i++) {
    const here = norm[i];
    if (!here) continue;
    const next = norm[i + 1] ?? "";
    const joined = next ? `${here} ${next}` : here;
    const at = joined.indexOf(phrase);
    // Starts in this line (a match that starts in the next line is the next line's).
    if (at < 0 || at > here.length) continue;
    const runsOn = at + phrase.length > here.length;
    out.push({
      index: i,
      start: segments[i].start,
      text: runsOn && segments[i + 1] ? `${segments[i].text} ${segments[i + 1].text}` : segments[i].text,
    });
  }
  return out;
}
