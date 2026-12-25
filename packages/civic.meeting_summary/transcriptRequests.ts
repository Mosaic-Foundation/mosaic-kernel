// civic.meeting_summary — a meeting's transcript, captions first (0.5.0, Adam
// 2026-12-18).
//
// WHY: the transcript service (Supadata) answers a video without YouTube
// captions by making a transcript from the audio, about 2 credits a minute,
// as a job to collect later. The job asked in that mode without meaning to
// and never collected the answer: it paid about 360 credits for a 3-hour
// meeting, threw the transcript away, and the meeting waited, to be paid for
// again the next day (675 credits in one day, Dec 16 2026).
//
// Now, for each meeting's video:
//   1. A transcript made earlier and kept here is used, at no cost.
//   2. Otherwise the video's own captions (1 credit).
//   3. No captions, and the meeting is at least GENERATE_AFTER_DAYS old: the
//      service makes one, once, within the hub's monthly budget, and it is
//      kept here. A job still working is collected on a later run.
// So the video's summary never waits on minutes, and a month's spending has
// a ceiling an admin sets.

import type { GeneratedTranscript } from "@civic-social/plugin-sdk";
import type { TranscriptSegment } from "./models.js";
import { meetingSummaryHost } from "./host.js";
import { isTimedTranscript } from "./readiness.js";

export const TRANSCRIPT_REQUESTS_TABLE = "meeting_transcript_requests";

/** Days a meeting waits for YouTube's captions before the service is asked to make a transcript. */
export const GENERATE_AFTER_DAYS = 2;

/** A hub's monthly budget for made transcripts, in the service's credits, when unset (about two 3-hour meetings). */
export const DEFAULT_TRANSCRIPT_BUDGET = 800;

/** What a made transcript is reckoned to cost before the service says: a 3-hour meeting. */
export const ESTIMATED_CREDITS = 360;

/** How often a recording may be made into a transcript (a job lost before it was collected is asked once more). */
export const MAX_ATTEMPTS = 2;

/** How long one run waits for a job it started before leaving it to a later run. */
const WAIT_FOR_JOB_MS = 90_000;
const POLL_EVERY_MS = 5_000;

export interface TranscriptRequestRow {
  video_url: string;
  status: "pending" | "done" | "failed";
  job_id: string | null;
  credits: number;
  attempts: number;
  segments: TranscriptSegment[];
  error: string | null;
  requested_at: string;
}

/** What a run did about made transcripts, for its report and the admin digest. */
export interface TranscriptSpending {
  /** Recordings the service was asked to transcribe this run. */
  generated: Array<{ video_url: string; credits: number }>;
  /** Recordings that needed one but the month's budget was spent. */
  over_budget: string[];
  /** This month's credits on made transcripts, after this run. */
  month_credits: number;
  budget: number;
}

export function newSpending(budget: number): TranscriptSpending {
  return { generated: [], over_budget: [], month_credits: 0, budget };
}

/** The hub's "Monthly budget for made transcripts" (0 = never make one), or the default. */
export function transcriptBudget(raw: string | null | undefined): number {
  const v = (raw ?? "").trim();
  if (!/^\d+$/.test(v)) return DEFAULT_TRANSCRIPT_BUDGET;
  return Number(v);
}

/** The first moment of `now`'s calendar month, UTC, as the service bills. */
export function monthStart(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

/** A made transcript may be asked for: no captions, waited long enough, budget left. Pure. */
export function mayGenerate(opts: {
  daysSinceMeeting: number;
  monthCredits: number;
  budget: number;
  attempts: number;
  /** Made transcripts asked for already this run: one a run, so a run keeps its time. */
  madeThisRun?: number;
}): "yes" | "too_soon" | "over_budget" | "tried" | "next_run" {
  if (opts.attempts >= MAX_ATTEMPTS) return "tried";
  if (opts.daysSinceMeeting < GENERATE_AFTER_DAYS) return "too_soon";
  if (opts.budget <= 0 || opts.monthCredits + ESTIMATED_CREDITS > opts.budget) return "over_budget";
  if ((opts.madeThisRun ?? 0) > 0) return "next_run";
  return "yes";
}

/** The video adapter's `code` for "this video has no captions" (src/adapters/video.ts NO_CAPTIONS). */
const NO_CAPTIONS = "no_captions";

export function isNoCaptions(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === NO_CAPTIONS;
}

// --- Store -------------------------------------------------------------------

const db = () => meetingSummaryHost.get().db();

function asRow(r: Record<string, unknown>): TranscriptRequestRow {
  return {
    video_url: String(r.video_url ?? ""),
    status: r.status === "done" ? "done" : r.status === "failed" ? "failed" : "pending",
    job_id: typeof r.job_id === "string" ? r.job_id : null,
    credits: Number(r.credits ?? 0) || 0,
    attempts: Number(r.attempts ?? 1) || 1,
    segments: Array.isArray(r.segments) ? (r.segments as TranscriptSegment[]) : [],
    error: typeof r.error === "string" ? r.error : null,
    requested_at: String(r.requested_at ?? ""),
  };
}

export async function getRequest(videoUrl: string): Promise<TranscriptRequestRow | null> {
  const r = await db()
    .from(TRANSCRIPT_REQUESTS_TABLE)
    .select<Record<string, unknown>>("video_url, status, job_id, credits, attempts, segments, error, requested_at")
    .eq("video_url", videoUrl)
    .maybeSingle();
  return r ? asRow(r) : null;
}

/** This hub's credits on made transcripts since `since`. */
export async function creditsSince(since: string): Promise<number> {
  const rows = await db()
    .from(TRANSCRIPT_REQUESTS_TABLE)
    .select<Record<string, unknown>>("credits")
    .gte("requested_at", since);
  return rows.reduce((n, r) => n + (Number(r.credits) || 0), 0);
}

async function saveRequest(row: Partial<TranscriptRequestRow> & { video_url: string }): Promise<void> {
  await db()
    .from(TRANSCRIPT_REQUESTS_TABLE)
    .upsert(row as unknown as Record<string, unknown>, { onConflict: "hub_id,video_url" });
}

// --- The ladder ----------------------------------------------------------------

/** Not ready yet: the run counts the meeting as waiting (the pipeline turns any throw into that). */
function notYet(message: string): Error {
  return new Error(message);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function finish(videoUrl: string, answer: GeneratedTranscript, attempts: number, requestedAt?: string): Promise<TranscriptSegment[]> {
  if (answer.status === "done") {
    await saveRequest({
      video_url: videoUrl, status: "done", job_id: null, segments: answer.segments, error: null, attempts,
      ...(requestedAt ? { requested_at: requestedAt } : {}),
    });
    return answer.segments;
  }
  if (answer.status === "failed") {
    await saveRequest({ video_url: videoUrl, status: "failed", error: answer.error, attempts });
    throw notYet(`the transcript service could not make a transcript: ${answer.error}`);
  }
  throw notYet("the transcript service is still making this meeting's transcript; collected on a later run");
}

/** Wait a while for a job, then leave it to a later run. */
async function waitForJob(jobId: string, collect: (id: string) => Promise<GeneratedTranscript>): Promise<GeneratedTranscript> {
  const until = Date.now() + WAIT_FOR_JOB_MS;
  let last: GeneratedTranscript = { status: "pending", jobId, credits: 0 };
  while (Date.now() < until) {
    await sleep(POLL_EVERY_MS);
    last = await collect(jobId);
    if (last.status !== "pending") return last;
  }
  return last;
}

/**
 * The transcript of one meeting's video, by the ladder above. Throws when
 * there is none yet; the pipeline then waits (or, past its grace, writes
 * from minutes alone).
 */
export async function transcriptFor(
  videoUrl: string,
  opts: { daysSinceMeeting: number; spending: TranscriptSpending; now?: Date },
): Promise<TranscriptSegment[]> {
  const video = meetingSummaryHost.get().adapter("video");
  // The table is new in 0.5.0 and needs the hub's Update to be granted: until
  // then (or if it cannot be read) the captions still work, and nothing is
  // made, since nothing could be counted.
  let ledger = true;
  let kept: TranscriptRequestRow | null = null;
  try {
    kept = await getRequest(videoUrl);
  } catch (err) {
    ledger = false;
    console.warn(`[meeting-summary] transcript requests unreadable: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (kept?.status === "done" && kept.segments.length > 0) return kept.segments;
  if (kept?.status === "pending" && kept.job_id && video.generatedTranscript) {
    const answer = await video.generatedTranscript(kept.job_id);
    if (answer.status === "done" || answer.status === "pending") return finish(videoUrl, answer, kept.attempts);
    // Failed, or collected too late (the service keeps a result an hour):
    // recorded, and asked once more below if attempts allow.
    await saveRequest({ video_url: videoUrl, status: "failed", error: answer.error, attempts: kept.attempts });
    kept.status = "failed";
  }

  try {
    const captions = await video.transcript(videoUrl);
    // An answer with no timed lines is no captions too (2026-12-24): Floyd's
    // Dec 15 meeting got one every day and waited a week, never made.
    if (isTimedTranscript(captions)) return captions;
    if (!video.generateTranscript) return captions;
  } catch (err) {
    if (!isNoCaptions(err) || !video.generateTranscript) throw err;
  }

  if (!ledger) {
    throw notYet("the video has no captions; making a transcript waits for Meeting summaries' Update on this hub");
  }
  const now = opts.now ?? new Date();
  const month = await creditsSince(monthStart(now));
  opts.spending.month_credits = month;
  const verdict = mayGenerate({
    daysSinceMeeting: opts.daysSinceMeeting,
    monthCredits: month,
    budget: opts.spending.budget,
    attempts: kept?.attempts ?? 0,
    madeThisRun: opts.spending.generated.length,
  });
  if (verdict === "too_soon") throw notYet("the video has no captions yet");
  if (verdict === "next_run") throw notYet("the video has no captions; its transcript is made on the next run (one a run)");
  if (verdict === "tried") throw notYet("the video has no captions, and making a transcript has failed before");
  if (verdict === "over_budget") {
    opts.spending.over_budget.push(videoUrl);
    throw notYet("the video has no captions, and this month's budget for made transcripts is spent");
  }

  const attempts = (kept?.attempts ?? 0) + 1;
  const requestedAt = now.toISOString();
  const started = await video.generateTranscript(videoUrl);
  const credits = started.credits > 0 ? started.credits : ESTIMATED_CREDITS;
  opts.spending.generated.push({ video_url: videoUrl, credits });
  opts.spending.month_credits = month + credits;
  await saveRequest({
    video_url: videoUrl,
    status: started.status === "failed" ? "failed" : "pending",
    job_id: started.status === "pending" ? started.jobId : null,
    credits: (kept?.credits ?? 0) + credits,
    attempts,
    error: started.status === "failed" ? started.error : null,
    requested_at: requestedAt,
    finished_at: null,
  } as Partial<TranscriptRequestRow> & { video_url: string });
  if (started.status === "pending" && video.generatedTranscript) {
    return finish(videoUrl, await waitForJob(started.jobId, video.generatedTranscript), attempts);
  }
  return finish(videoUrl, started, attempts);
}
