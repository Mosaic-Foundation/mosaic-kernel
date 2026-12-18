// Meeting summaries through the AI batch service (Adam, 2026-12-18): the
// scheduled run sends the summary at half price and picks it up on a later
// run; an admin's Run now asks at once. summarizeMeeting with a fake batch.

import { describe, expect, it, vi } from "vitest";
import { summarizeMeeting, summaryBatchKey, SUMMARY_EFFORT } from "../../packages/civic.meeting_summary/pipeline.js";
import { AiSummaryPendingError } from "../../packages/civic.meeting_summary/readiness.js";
import type {
  BatchedAnswer,
  BatchedSummaryAsk,
  BatchedSummaryContext,
  CallClaudeFn,
  MeetingEntry,
  MeetingSummaryConfig,
} from "../../packages/civic.meeting_summary/models.js";
import { MEETING_SUMMARY_MODEL } from "../../packages/civic.meeting_summary/job.js";

const cfg: MeetingSummaryConfig = { source_url: "", channel_id: "UCx", extraction_instructions: "", model: MEETING_SUMMARY_MODEL };

const entry: MeetingEntry = {
  meeting_title: "Council Regular Meeting",
  meeting_date: "2026-12-09",
  source_minutes_url: null,
  source_agenda_url: null,
  source_video_url: "https://www.youtube.com/watch?v=abc",
  additional_video_urls: [],
  source_id: "youtube:UCx:2026-12-09:council",
};

const TRANSCRIPT = [
  { start: 0, text: "Call to order." },
  { start: 420, text: "Broadband update." },
];
const BLOCKS = JSON.stringify({
  blocks: [{ topic_title: "Broadband", topic_summary: "An update.", start_time_seconds: 420, action_taken: null }],
});

/** A batch service kept in memory: send stores, `answer` makes it ready. */
function fakeBatch() {
  const rows = new Map<string, { input: Parameters<CallClaudeFn>[0]; context: BatchedSummaryContext; text?: string }>();
  const ask: BatchedSummaryAsk = {
    peek: vi.fn(async (key: string): Promise<BatchedAnswer | null> => {
      const row = rows.get(key);
      if (!row) return null;
      if (row.text === undefined) return { status: "pending" };
      rows.delete(key);
      return { status: "ready", text: row.text, model: MEETING_SUMMARY_MODEL, context: row.context };
    }),
    send: vi.fn(async (key: string, input: Parameters<CallClaudeFn>[0], context: BatchedSummaryContext): Promise<BatchedAnswer> => {
      rows.set(key, { input, context });
      return { status: "pending" };
    }),
  };
  return { ask, rows, answer: (text: string) => rows.forEach((r) => (r.text = text)) };
}

function deps(batch: BatchedSummaryAsk) {
  return {
    fetchPdf: vi.fn(async () => ({ bytes: new Uint8Array([1]), mime: "application/pdf" })),
    fetchYouTubeTranscript: vi.fn(async () => TRANSCRIPT),
    callClaude: vi.fn(async (_i: Parameters<CallClaudeFn>[0]) => ({ text: BLOCKS, model: MEETING_SUMMARY_MODEL })),
    batch,
  };
}

describe("a scheduled run sends the summary to the batch service", () => {
  it("uses Claude Sonnet 5.5 at low effort", () => {
    expect(MEETING_SUMMARY_MODEL).toBe("claude-sonnet-5-5");
    expect(SUMMARY_EFFORT).toBe("low");
  });

  it("sends once, says it is pending, and asks nothing at once", async () => {
    const b = fakeBatch();
    const d = deps(b.ask);
    await expect(summarizeMeeting(entry, cfg, d)).rejects.toSatisfy((e) => e instanceof AiSummaryPendingError && e.sent);
    expect(d.callClaude).not.toHaveBeenCalled();
    expect(b.ask.send).toHaveBeenCalledTimes(1);
    const [key, input, context] = vi.mocked(b.ask.send).mock.calls[0]!;
    expect(key).toBe(summaryBatchKey(entry, "recording", null, MEETING_SUMMARY_MODEL));
    expect(input).toMatchObject({ model: "claude-sonnet-5-5", effort: "low", maxTokens: 16000 });
    expect(context.transcript).toEqual(TRANSCRIPT);
  });

  it("while the batch works, a later run fetches nothing again", async () => {
    const b = fakeBatch();
    await summarizeMeeting(entry, cfg, deps(b.ask)).catch(() => {});
    const d = deps(b.ask);
    await expect(summarizeMeeting(entry, cfg, d)).rejects.toSatisfy((e) => e instanceof AiSummaryPendingError && !e.sent);
    expect(d.fetchYouTubeTranscript).not.toHaveBeenCalled();
    expect(d.fetchPdf).not.toHaveBeenCalled();
  });

  it("once back, the run builds the summary from the answer and the kept transcript, without the transcript service", async () => {
    const b = fakeBatch();
    await summarizeMeeting(entry, cfg, deps(b.ask)).catch(() => {});
    b.answer(BLOCKS);
    const d = deps(b.ask);
    const result = await summarizeMeeting(entry, cfg, d);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0].start_time_seconds).toBe(420);
    expect(result.transcript).toEqual(TRANSCRIPT);
    expect(result.model).toBe("claude-sonnet-5-5");
    expect(d.fetchYouTubeTranscript).not.toHaveBeenCalled();
    expect(d.callClaude).not.toHaveBeenCalled();
  });

  it("an answer with no timestamps is asked once more at once, from the kept transcript", async () => {
    const b = fakeBatch();
    await summarizeMeeting(entry, cfg, deps(b.ask)).catch(() => {});
    b.answer(JSON.stringify({ blocks: [{ topic_title: "T", topic_summary: "S", start_time_seconds: null, action_taken: null }] }));
    const d = deps(b.ask);
    const result = await summarizeMeeting(entry, cfg, d);
    expect(d.callClaude).toHaveBeenCalledTimes(1);
    expect(vi.mocked(d.callClaude).mock.calls[0]![0].userText).toContain("Broadband update.");
    expect(result.quality_flag).toBeNull();
  });

  it("without a batch (an admin's Run now as the job wires it), asks at once", async () => {
    const d = { ...deps(fakeBatch().ask), batch: undefined };
    const result = await summarizeMeeting(entry, cfg, d);
    expect(d.callClaude).toHaveBeenCalledTimes(1);
    expect(result.blocks).toHaveLength(1);
  });
});
