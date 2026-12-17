// Meeting transcripts (Meeting summaries 0.4.0): how a phrase is found among
// caption lines, and which summaries the morning run fetches transcripts for.

import { describe, it, expect } from "vitest";
import {
  cleanSegments,
  findMatches,
  fullTextOf,
  normalizeForSearch,
  searchPhrase,
} from "../../packages/civic.meeting_summary/transcriptText.js";
import { summariesNeedingTranscripts } from "../../packages/civic.meeting_summary/job.js";

const lines = [
  { start: 0, text: "Call to order." },
  { start: 65, text: ">> The proposed Data Center on Route 8," },
  { start: 70, text: "we heard from residents about the data" },
  { start: 74, text: "center's water use and noise." },
  { start: 3725, text: "Motion to table the data-center rezoning." },
];

describe("searchPhrase / normalizeForSearch", () => {
  it("lower-cases, drops punctuation and collapses spaces", () => {
    expect(normalizeForSearch("  >> Data-Center, Route 8! ")).toBe("data center route 8");
    expect(searchPhrase("Data   Centers?")).toBe("data centers");
  });

  it("reads anything that is not text as no search", () => {
    expect(searchPhrase(undefined)).toBe("");
    expect(searchPhrase(["data"])).toBe("");
    expect(searchPhrase("  ...  ")).toBe("");
  });

  it("caps a very long phrase", () => {
    expect(searchPhrase("a".repeat(500)).length).toBe(100);
  });
});

describe("findMatches", () => {
  it("finds every line a phrase starts in, with its exact second", () => {
    const m = findMatches(lines, searchPhrase("data center"));
    expect(m.map((x) => x.start)).toEqual([65, 70, 3725]);
  });

  it("finds a phrase broken across two caption lines and shows both lines", () => {
    const m = findMatches(lines, searchPhrase("data center"));
    const broken = m.find((x) => x.start === 70)!;
    expect(broken.text).toBe("we heard from residents about the data center's water use and noise.");
  });

  it("never counts the same moment twice", () => {
    const m = findMatches(lines, searchPhrase("center"));
    expect(m.map((x) => x.start)).toEqual([65, 74, 3725]);
  });

  it("matches the start of longer words (data center finds data centers)", () => {
    const m = findMatches([{ start: 5, text: "Two data centers are proposed." }], searchPhrase("data center"));
    expect(m).toHaveLength(1);
  });

  it("stops at the limit, and finds nothing for an empty phrase", () => {
    expect(findMatches(lines, searchPhrase("data"), 1)).toHaveLength(1);
    expect(findMatches(lines, "")).toEqual([]);
  });
});

describe("cleanSegments / fullTextOf", () => {
  it("keeps whole-second, ordered lines with text, dropping the rest", () => {
    const clean = cleanSegments([
      { start: 12.7, text: "  second   line " },
      { start: 3, text: "first" },
      { start: Number.NaN, text: "bad time" },
      { start: 20, text: "   " },
    ]);
    expect(clean).toEqual([
      { start: 3, text: "first" },
      { start: 12, text: "second line" },
    ]);
  });

  it("joins the whole transcript as one searchable string, across line breaks", () => {
    expect(fullTextOf(lines)).toContain("about the data center s water use");
  });
});

describe("summariesNeedingTranscripts", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  const s = (id: string, date: string, video: string | null = `https://youtu.be/${id}`, sample = false) => ({
    id,
    video_url: video,
    is_sample: sample,
    meeting_date: date,
  });

  it("picks summaries with a recording and no kept transcript, newest meetings first, up to the limit", () => {
    const todo = summariesNeedingTranscripts(
      [s("a", "2026-10-01"), s("b", "2026-12-01"), s("c", "2026-11-01")],
      new Map(),
      now,
      2,
    );
    expect(todo.map((t) => t.id)).toEqual(["b", "c"]);
  });

  it("skips samples, summaries with no recording, and ones already kept", () => {
    const kept = new Map([["d", { status: "saved" as const, fetched_at: "2026-12-01T00:00:00Z", video_url: "https://youtu.be/d" }]]);
    const todo = summariesNeedingTranscripts(
      [s("a", "2026-12-01", null), s("b", "2026-12-01", "https://youtu.be/b", true), s("d", "2026-12-01")],
      kept,
      now,
      10,
    );
    expect(todo).toEqual([]);
  });

  it("tries a failed fetch again only after a week", () => {
    const recent = new Map([["a", { status: "unavailable" as const, fetched_at: "2026-12-15T00:00:00Z", video_url: "https://youtu.be/a" }]]);
    const old = new Map([["a", { status: "unavailable" as const, fetched_at: "2026-12-01T00:00:00Z", video_url: "https://youtu.be/a" }]]);
    expect(summariesNeedingTranscripts([s("a", "2026-12-01")], recent, now, 10)).toEqual([]);
    expect(summariesNeedingTranscripts([s("a", "2026-12-01")], old, now, 10).map((t) => t.id)).toEqual(["a"]);
  });

  it("fetches again when the summary now points at a different recording", () => {
    const kept = new Map([["a", { status: "saved" as const, fetched_at: "2026-12-16T00:00:00Z", video_url: "https://youtu.be/old" }]]);
    expect(summariesNeedingTranscripts([s("a", "2026-12-01")], kept, now, 10).map((t) => t.id)).toEqual(["a"]);
  });
});
