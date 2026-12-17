// civic.meeting_summary — each meeting's timed transcript (0.4.0, Adam
// 2026-12-17): kept so residents can read the whole meeting, search it, and
// open the recording at the exact moment something was said.
//
// The job already fetches the recording's captions to write the summary; it
// now keeps them in `meeting_transcripts` (./migrations). Summaries written
// before 0.4.0 get theirs fetched a few per run (fillMissingTranscripts in
// ./job.ts).
//
// The pure parts (normalizing text, finding a phrase among caption lines) are
// ./transcriptText.ts, so the page's search and the server's search agree.

import type { TranscriptSegment } from "./models.js";
import { meetingSummaryHost } from "./host.js";
import { cleanSegments, fullTextOf } from "./transcriptText.js";

export {
  cleanSegments,
  findMatches,
  fullTextOf,
  MAX_QUERY_LENGTH,
  normalizeForSearch,
  searchPhrase,
  type TranscriptMatch,
} from "./transcriptText.js";

export const TRANSCRIPTS_TABLE = "meeting_transcripts";

/** A failed fetch is tried again after this long, not on every run. */
export const UNAVAILABLE_RETRY_DAYS = 7;

export type TranscriptStatus = "saved" | "unavailable";

export interface TranscriptRow {
  process_id: string;
  video_url: string;
  segments: TranscriptSegment[];
  full_text: string;
  status: TranscriptStatus;
  problem: string | null;
  fetched_at: string;
}

// --- Store -------------------------------------------------------------------

const db = () => meetingSummaryHost.get().db();

function asRow(r: Record<string, unknown>): TranscriptRow {
  return {
    process_id: String(r.process_id),
    video_url: String(r.video_url ?? ""),
    segments: Array.isArray(r.segments) ? (r.segments as TranscriptSegment[]) : [],
    full_text: typeof r.full_text === "string" ? r.full_text : "",
    status: r.status === "unavailable" ? "unavailable" : "saved",
    problem: typeof r.problem === "string" ? r.problem : null,
    fetched_at: String(r.fetched_at ?? ""),
  };
}

/** Keep a meeting's transcript, replacing any kept before. Empty lines record a failed fetch. */
export async function saveTranscript(
  processId: string,
  videoUrl: string,
  segments: readonly TranscriptSegment[],
  problem: string | null = null,
): Promise<void> {
  const clean = cleanSegments(segments);
  await db()
    .from(TRANSCRIPTS_TABLE)
    .upsert(
      {
        process_id: processId,
        video_url: videoUrl,
        segments: clean,
        full_text: fullTextOf(clean),
        status: clean.length > 0 ? "saved" : "unavailable",
        problem: clean.length > 0 ? null : (problem ?? "no captions"),
        fetched_at: new Date().toISOString(),
      },
      { onConflict: "hub_id,process_id" },
    );
}

/** A meeting's kept transcript, or null when none has been fetched yet. */
export async function getTranscript(processId: string): Promise<TranscriptRow | null> {
  const r = await db()
    .from(TRANSCRIPTS_TABLE)
    .select<Record<string, unknown>>("process_id, video_url, segments, full_text, status, problem, fetched_at")
    .eq("process_id", processId)
    .maybeSingle();
  return r ? asRow(r) : null;
}

/** When each meeting's transcript was last fetched, and whether it worked: what the fill-in step needs. */
export async function transcriptStatuses(): Promise<Map<string, { status: TranscriptStatus; fetched_at: string; video_url: string }>> {
  const rows = await db()
    .from(TRANSCRIPTS_TABLE)
    .select<Record<string, unknown>>("process_id, status, fetched_at, video_url");
  const out = new Map<string, { status: TranscriptStatus; fetched_at: string; video_url: string }>();
  for (const r of rows) {
    out.set(String(r.process_id), {
      status: r.status === "unavailable" ? "unavailable" : "saved",
      fetched_at: String(r.fetched_at ?? ""),
      video_url: String(r.video_url ?? ""),
    });
  }
  return out;
}

/**
 * The saved transcripts among `processIds` that contain `phrase` anywhere
 * (normalized, so across line breaks too). `phrase` is normalized, so it
 * holds only letters, digits and spaces and needs no escaping for LIKE.
 */
export async function transcriptsContaining(
  phrase: string,
  processIds: readonly string[],
): Promise<TranscriptRow[]> {
  if (!phrase || processIds.length === 0) return [];
  const rows = await db()
    .from(TRANSCRIPTS_TABLE)
    .select<Record<string, unknown>>("process_id, video_url, segments, full_text, status, problem, fetched_at")
    .eq("status", "saved")
    .in("process_id", processIds)
    .like("full_text", `%${phrase}%`);
  return rows.map(asRow);
}
