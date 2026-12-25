// Meeting summaries 0.5.0 (Adam, 2026-12-18): a summary from the meeting's
// video never depends on the minutes page, and a transcript the service makes
// from the audio is asked for on purpose, once, within a monthly budget, and
// kept.

import { beforeEach, describe, expect, it } from "vitest";
import { addChannelVideos, oneEntryPerVideo } from "../../packages/civic.meeting_summary/connectors/merge.js";
import {
  DEFAULT_TRANSCRIPT_BUDGET,
  GENERATE_AFTER_DAYS,
  mayGenerate,
  monthStart,
  newSpending,
  transcriptBudget,
  transcriptFor,
} from "../../packages/civic.meeting_summary/transcriptRequests.js";
import { meetingSummaryHost } from "../../packages/civic.meeting_summary/host.js";
import { fakeVideo } from "../../src/adapters/fakes/video.js";
import type { MeetingEntry } from "../../packages/civic.meeting_summary/models.js";

function entry(date: string, title: string, video: string | null = null, extra: Partial<MeetingEntry> = {}): MeetingEntry {
  return {
    meeting_title: title,
    meeting_date: date,
    source_minutes_url: null,
    source_agenda_url: video ? null : `https://example.test/${date}-agenda.pdf`,
    source_video_url: video,
    additional_video_urls: [],
    source_id: `${date}-${title}`,
    ...extra,
  };
}

describe("addChannelVideos: the channel read alongside a page", () => {
  const page = [
    entry("2026-12-15", "Regular Meeting"),
    entry("2026-11-17", "Regular Meeting", "https://www.youtube.com/watch?v=AAAAAAAAAAA"),
  ];

  it("gives a page meeting with no video the channel's only video that day", () => {
    const channel = [entry("2026-12-15", "Board of Supervisors Regular Meeting", "https://www.youtube.com/watch?v=BBBBBBBBBBB")];
    const out = addChannelVideos(page, channel);
    expect(out.entries[0].source_video_url).toBe("https://www.youtube.com/watch?v=BBBBBBBBBBB");
    expect(out.entries[0].source_agenda_url).toBe("https://example.test/2026-12-15-agenda.pdf");
    expect(out.entries[0].meeting_title).toBe("Regular Meeting");
    expect(out).toMatchObject({ attached: 1, added: 0 });
    expect(out.entries).toHaveLength(2);
  });

  it("skips the hub's excluded titles, so an EMS Board video is never attached", () => {
    const channel = [entry("2026-12-15", "EMS Board Meeting", "https://www.youtube.com/watch?v=CCCCCCCCCCC")];
    const out = addChannelVideos(page, channel, "EMS Board,EMS Meeting");
    expect(out.entries[0].source_video_url).toBeNull();
    expect(out).toMatchObject({ attached: 0, added: 0 });
  });

  it("picks among several videos that day by the title's words, and none when it cannot tell", () => {
    const two = [
      entry("2026-12-15", "Budget Workshop", "https://www.youtube.com/watch?v=DDDDDDDDDDD"),
      entry("2026-12-15", "Regular Meeting Part 1", "https://www.youtube.com/watch?v=EEEEEEEEEEE"),
    ];
    expect(addChannelVideos(page, two).entries[0].source_video_url).toBe("https://www.youtube.com/watch?v=EEEEEEEEEEE");
    const unclear = [
      entry("2026-12-15", "Session A", "https://www.youtube.com/watch?v=DDDDDDDDDDD"),
      entry("2026-12-15", "Session B", "https://www.youtube.com/watch?v=EEEEEEEEEEE"),
    ];
    expect(addChannelVideos(page, unclear).entries[0].source_video_url).toBeNull();
  });

  it("adds a meeting that is only on the channel, but not a second one on a day the page lists", () => {
    const channel = [
      entry("2026-12-01", "Special Called Meeting", "https://www.youtube.com/watch?v=FFFFFFFFFFF"),
      entry("2026-11-17", "Regular Meeting", "https://www.youtube.com/watch?v=GGGGGGGGGGG"),
    ];
    const out = addChannelVideos(page, channel);
    expect(out.added).toBe(1);
    expect(out.entries.map((e) => e.meeting_date)).toEqual(["2026-12-15", "2026-11-17", "2026-12-01"]);
  });

  it("leaves a video the page already links with its own meeting", () => {
    const channel = [entry("2026-11-17", "Regular Meeting", "https://www.youtube.com/watch?v=AAAAAAAAAAA")];
    const out = addChannelVideos(page, channel);
    expect(out).toMatchObject({ attached: 0, added: 0 });
  });
});

describe("oneEntryPerVideo: Floyd's /live/ links (Dec 15 2026)", () => {
  const live = (q: string) => `https://www.youtube.com/live/Wo0QwyFgkos?si=${q}`;
  it("puts every link in the watch form the transcript service takes", () => {
    const { entries } = oneEntryPerVideo([entry("2026-12-15", "Regular Meeting", live("KB2oMgwVUdHMqkf2"))]);
    expect(entries[0].source_video_url).toBe("https://www.youtube.com/watch?v=Wo0QwyFgkos");
  });
  it("keeps the meeting and leaves out the items that link part-way into its recording", () => {
    const { entries, dropped } = oneEntryPerVideo([
      entry("2026-12-15", "Public Hearing - Ordinance to Relocate Registrar", live("1d817_NLG-1d880r&amp;t=18486")),
      entry("2026-12-15", "Public Hearing - Concerning Proposed Sale of Public Property", live("nnmXMmhf5XnFm3B7&amp;t=16895")),
      entry("2026-12-15", "Regular Meeting", live("KB2oMgwVUdHMqkf2")),
      entry("2026-12-03", "Road Abandonment Workshop", null, { source_minutes_url: "https://x.test/m.pdf" }),
    ]);
    expect(entries.map((e) => e.meeting_title)).toEqual(["Regular Meeting", "Road Abandonment Workshop"]);
    expect(dropped).toHaveLength(2);
  });
  it("leaves two different recordings on one day alone", () => {
    const { entries } = oneEntryPerVideo([
      entry("2026-12-15", "Budget Workshop", "https://www.youtube.com/watch?v=aaaaaaaaaaa"),
      entry("2026-12-15", "Regular Meeting", "https://www.youtube.com/watch?v=bbbbbbbbbbb"),
    ]);
    expect(entries).toHaveLength(2);
  });
});

describe("mayGenerate and the budget", () => {
  it("waits two days for captions, then asks once a run within the budget", () => {
    const base = { daysSinceMeeting: GENERATE_AFTER_DAYS, monthCredits: 0, budget: 800, attempts: 0 };
    expect(mayGenerate({ ...base, daysSinceMeeting: 1 })).toBe("too_soon");
    expect(mayGenerate(base)).toBe("yes");
    expect(mayGenerate({ ...base, madeThisRun: 1 })).toBe("next_run");
    expect(mayGenerate({ ...base, monthCredits: 500 })).toBe("over_budget");
    expect(mayGenerate({ ...base, budget: 0 })).toBe("over_budget");
    expect(mayGenerate({ ...base, attempts: 2 })).toBe("tried");
  });

  it("reads the setting, 0 meaning never, empty meaning the default", () => {
    expect(transcriptBudget("")).toBe(DEFAULT_TRANSCRIPT_BUDGET);
    expect(transcriptBudget("0")).toBe(0);
    expect(transcriptBudget("1500")).toBe(1500);
    expect(transcriptBudget("lots")).toBe(DEFAULT_TRANSCRIPT_BUDGET);
  });

  it("counts the month from its first day, UTC", () => {
    expect(monthStart(new Date("2026-12-18T04:00:00Z"))).toBe("2026-12-01T00:00:00.000Z");
  });
});

// --- transcriptFor against an in-memory table and the fake video adapter -----

type Row = Record<string, unknown>;
let rows: Row[] = [];
let video = fakeVideo();

function table() {
  const filters: Array<(r: Row) => boolean> = [];
  const q = {
    select: () => q,
    eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), q),
    gte: (col: string, v: string) => (filters.push((r) => String(r[col]) >= v), q),
    maybeSingle: async () => rows.find((r) => filters.every((f) => f(r))) ?? null,
    then: (ok: (v: Row[]) => unknown) => Promise.resolve(rows.filter((r) => filters.every((f) => f(r)))).then(ok),
    upsert: async (row: Row) => {
      const i = rows.findIndex((r) => r.video_url === row.video_url);
      if (i >= 0) rows[i] = { ...rows[i], ...row };
      else rows.push({ credits: 0, attempts: 1, segments: [], ...row });
      return null;
    },
  };
  return q;
}

beforeEach(() => {
  rows = [];
  video = fakeVideo();
  meetingSummaryHost.bind({
    db: () => ({ from: () => table() }),
    adapter: () => video,
  } as never);
});

describe("transcriptFor: captions first", () => {
  it("uses the video's captions and makes nothing", async () => {
    const spending = newSpending(800);
    const lines = await transcriptFor("https://www.youtube.com/watch?v=withcaption", { daysSinceMeeting: 3, spending });
    expect(lines.length).toBe(2);
    expect(video.generated).toEqual([]);
    expect(rows).toEqual([]);
  });

  it("waits while a captionless meeting is under two days old", async () => {
    const spending = newSpending(800);
    await expect(transcriptFor("https://x.test/no-captions", { daysSinceMeeting: 1, spending })).rejects.toThrow(/no captions yet/);
    expect(video.generated).toEqual([]);
  });

  it("then makes one, keeps it, and never pays for it again", async () => {
    const spending = newSpending(800);
    const url = "https://x.test/no-captions";
    const lines = await transcriptFor(url, { daysSinceMeeting: 2, spending });
    expect(lines.length).toBe(2);
    expect(spending.generated).toEqual([{ video_url: url, credits: 360 }]);
    expect(rows[0]).toMatchObject({ status: "done", credits: 360 });
    const again = await transcriptFor(url, { daysSinceMeeting: 3, spending: newSpending(800) });
    expect(again.length).toBe(2);
    expect(video.generated).toEqual([url]);
  });

  it("refuses past the month's budget, and says so", async () => {
    rows.push({ video_url: "https://x.test/earlier", status: "done", credits: 700, attempts: 1, segments: [], requested_at: new Date().toISOString() });
    const spending = newSpending(800);
    await expect(transcriptFor("https://x.test/no-captions", { daysSinceMeeting: 5, spending })).rejects.toThrow(/budget/);
    expect(spending.over_budget).toEqual(["https://x.test/no-captions"]);
    expect(video.generated).toEqual([]);
  });

  it("treats captions that come back empty as none, and makes one (Floyd, Dec 15 2026)", async () => {
    const fake = fakeVideo();
    video = Object.assign(fake, { transcript: async () => [] });
    const url = "https://www.youtube.com/watch?v=Wo0QwyFgkos";
    const lines = await transcriptFor(url, { daysSinceMeeting: 9, spending: newSpending(800) });
    expect(lines.length).toBe(2);
    expect(fake.generated).toEqual([url]);
    expect(rows[0]).toMatchObject({ status: "done" });
  });

  it("keeps a slow job and collects it on a later run without asking again", async () => {
    const url = "https://x.test/no-captions-slow-job";
    rows.push({ video_url: url, status: "pending", job_id: "fake-job", credits: 360, attempts: 1, segments: [], requested_at: new Date().toISOString() });
    const lines = await transcriptFor(url, { daysSinceMeeting: 3, spending: newSpending(800) });
    expect(lines.length).toBe(2);
    expect(video.generated).toEqual([]);
    expect(rows[0]).toMatchObject({ status: "done" });
  });
});
