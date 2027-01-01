// The Roundup feature (features/roundup): what a roundup lists, when one is
// due, the text an admin pastes, the places list, and the job end to end on
// a memory store. Nothing here reads another plugin: the feature works the
// same whether Fediverse, or any other, is on or off.

import { describe, expect, it } from "vitest";
import type { ClosingSoonItem, OpenItem, PublicActivityItem } from "../../src/sdk/index.js";
import {
  buildSections,
  countsLine,
  dayOf,
  intervalOf,
  isEmpty,
  openingLine,
  parsePlaces,
  periodStart,
  roundupDue,
  shareText,
  TEXT_SHOWN,
  tidySections,
} from "../../features/roundup/build.js";
import { readyEmail } from "../../features/roundup/email.js";
import { makeRoundup, runRoundupJob, type JobDeps } from "../../features/roundup/job.js";
import { memoryStore } from "../../features/roundup/store.js";
import { ROUNDUP_MANIFEST } from "../../features/roundup/manifest.js";

const HUB = "https://floyd.example";
const TZ = "America/New_York";

let n = 0;
function item(kind: string, title: string, over: Partial<PublicActivityItem> = {}): PublicActivityItem {
  n++;
  const at = over.recorded_at ?? `2026-12-1${n % 8}T15:00:00Z`;
  return {
    event_id: `ev_${n}`,
    recorded_at: at,
    occurred_at: at,
    event_type: "x",
    kind: kind as PublicActivityItem["kind"],
    pill: { "vote-open": "Vote", proposal: "Proposal", brief: "Outcome", news: "News", event: "Event", "vote-results": "Results" }[kind] ?? "Item",
    process_id: over.process_id ?? `proc_${n}`,
    process_type: "civic.x",
    title,
    url: `${HUB}/process/${over.process_id ?? `proc_${n}`}`,
    activity_iri: `${HUB}/events/ev_${n}`,
    process_iri: `${HUB}/process/${over.process_id ?? `proc_${n}`}`,
    description: null,
    image: null,
    ...over,
  };
}

function closing(id: string, title: string, at = "2026-12-22T22:00:00Z"): ClosingSoonItem {
  return { process_id: id, type: "civic.vote", type_label: "Vote", title, closes_at: at, url: `${HUB}/vote/${id}` };
}

function openItem(id: string, title: string, label = "Proposal"): OpenItem {
  return { process_id: id, type: "civic.proposal", type_label: label, title, created_at: "2026-11-01T12:00:00Z", url: `${HUB}/proposals/${id}` };
}

describe("what a roundup lists", () => {
  it("puts closing soon first, then new, then results, each item once", () => {
    const s = buildSections(
      [
        item("vote-open", "Library hours", { process_id: "p_lib" }),
        item("proposal", "Crosswalk on Main", { process_id: "p_walk" }),
        item("brief", "Park survey outcome", { process_id: "p_park" }),
        item("proposal", "Crosswalk on Main", { process_id: "p_walk" }),
      ],
      [closing("p_lib", "Library hours")],
    );
    expect(s.closing.map((l) => l.title)).toEqual(["Library hours"]);
    expect(s.new.map((l) => l.title)).toEqual(["Crosswalk on Main"]);
    expect(s.results.map((l) => l.title)).toEqual(["Park survey outcome"]);
  });

  it("leaves out synced news and anything backdated more than two days", () => {
    const s = buildSections(
      [
        item("news", "County press release"),
        item("brief", "Old meeting", { recorded_at: "2026-12-17T12:00:00Z", occurred_at: "2026-11-01T12:00:00Z" }),
      ],
      [],
    );
    expect(isEmpty(s)).toBe(true);
  });

  it("lists what is still open after closing soon, without repeating closing soon or new, at most 10", () => {
    const s = buildSections(
      [item("proposal", "Crosswalk on Main", { process_id: "p_walk" })],
      [closing("p_lib", "Library hours")],
      [
        openItem("p_walk", "Crosswalk on Main"),
        openItem("p_lib", "Library hours", "Vote"),
        openItem("p_trail", "Trail clean-up", "Project"),
        ...Array.from({ length: 12 }, (_, i) => openItem(`p_${i}`, `Idea ${i}`)),
      ],
    );
    expect(s.open?.map((l) => l.title)).toEqual(["Trail clean-up", ...Array.from({ length: 9 }, (_, i) => `Idea ${i}`)]);
    expect(s.open?.[0]).toEqual({ title: "Trail clean-up", label: "Project", url: `${HUB}/proposals/p_trail` });
    expect(countsLine(s)).toBe("1 closing soon, 10 still open, 1 new");
  });

  it("makes a roundup from still open alone", () => {
    expect(isEmpty(buildSections([], [], [openItem("p_a", "A")]))).toBe(false);
    expect(isEmpty(buildSections([], [], []))).toBe(true);
  });

  it("reads a roundup saved before Still open", () => {
    expect(tidySections({ closing: [], new: [], results: [] }).open).toEqual([]);
  });

  it("says its counts in plain words", () => {
    const s = buildSections([item("proposal", "A"), item("brief", "B")], [closing("p_x", "C")]);
    expect(countsLine(s)).toBe("1 closing soon, 1 new, 1 result");
  });
});

describe("when a roundup is due", () => {
  // Thursday Dec 17 2026, 9 AM in New York.
  const thu9 = new Date("2026-12-17T14:00:00Z");
  const base = { interval: "weekly" as const, day: "thu" as const, timeZone: TZ, checkedDay: null, lastAt: null };

  it("is due on its day from 8 in the morning, hub time", () => {
    expect(roundupDue(base, thu9)).toEqual({ due: true, today: "2026-12-17" });
    expect(roundupDue(base, new Date("2026-12-17T12:30:00Z")).due).toBe(false); // 7:30 AM
    expect(roundupDue({ ...base, day: "fri" }, thu9).due).toBe(false);
  });

  it("looks once a day", () => {
    expect(roundupDue({ ...base, checkedDay: "2026-12-17" }, thu9).due).toBe(false);
  });

  it("waits out the interval since the last one", () => {
    expect(roundupDue({ ...base, lastAt: "2026-12-10T13:30:00Z" }, thu9).due).toBe(true);
    expect(roundupDue({ ...base, interval: "fortnightly", lastAt: "2026-12-10T13:30:00Z" }, thu9).due).toBe(false);
    expect(roundupDue({ ...base, interval: "fortnightly", lastAt: "2026-12-03T13:30:00Z" }, thu9).due).toBe(true);
  });

  it("reads unset or unknown settings as weekly on Thursday", () => {
    expect(intervalOf(undefined)).toBe("weekly");
    expect(intervalOf("hourly")).toBe("weekly");
    expect(dayOf("")).toBe("thu");
  });

  it("covers since the last roundup, never more than one interval back", () => {
    expect(periodStart("weekly", thu9, "2026-12-12T00:00:00Z")).toBe("2026-12-12T00:00:00Z");
    expect(periodStart("weekly", thu9, "2026-11-01T00:00:00Z")).toBe("2026-12-10T14:00:00.000Z");
    expect(periodStart("weekly", thu9, null)).toBe("2026-12-10T14:00:00.000Z");
  });
});

describe("the text to paste", () => {
  const sections = buildSections(
    Array.from({ length: TEXT_SHOWN + 2 }, (_, i) => item("proposal", `Idea ${i + 1}`)),
    [closing("p_v", "Library hours")],
  );
  const text = shareText({
    sections,
    opening: openingLine("", "Floyd Civic Hub", "weekly"),
    pageUrl: `${HUB}/roundup/2026-12-17`,
    origin: HUB,
    timeZone: TZ,
  });

  it("names the hub once, without doubling a name that starts with The", () => {
    expect(openingLine(null, "Floyd Civic Hub", "weekly")).toBe("Here's what's happening this week on the Floyd Civic Hub.");
    expect(openingLine(null, "The Valley Hub", "monthly")).toBe("Here's what's happening this month on The Valley Hub.");
    expect(openingLine("  Our own line.  ", "Floyd Civic Hub", "weekly")).toBe("Our own line.");
  });

  it("opens in the hub's voice, lists the first few, and has one link to the page", () => {
    expect(text.startsWith("Here's what's happening this week on the Floyd Civic Hub.")).toBe(true);
    expect(text).toContain("• Library hours (Vote, until Tue, Dec 22)");
    expect(text).toContain("• and 2 more");
    expect(text).toContain(`See it all and have your say: ${HUB}/roundup/2026-12-17`);
    expect(text.match(/\/process\//g)).toBeNull();
  });

  it("ends with the line that joining is easy", () => {
    expect(text.trim().endsWith(`Joining is free and takes a minute: ${HUB}`)).toBe(true);
  });

  it("uses the hub's own opening line when it has one", () => {
    expect(openingLine("Hi neighbors!", "Floyd", "weekly")).toBe("Hi neighbors!");
  });
});

describe("the places to share it", () => {
  it("reads one per line: a name and a link, a name alone, or a link alone", () => {
    const places = parsePlaces(
      "Floyd County Community | https://www.facebook.com/groups/123\nFloyd Press newsletter\n\nhttps://www.facebook.com/groups/456\nFloyd Press newsletter",
    );
    expect(places).toEqual([
      { key: "floyd-county-community", name: "Floyd County Community", url: "https://www.facebook.com/groups/123" },
      { key: "floyd-press-newsletter", name: "Floyd Press newsletter", url: null },
      { key: "facebook-com-groups-456", name: "facebook.com/groups/456", url: "https://www.facebook.com/groups/456" },
    ]);
  });

  it("are listed in the admins' email, with the text", () => {
    const email = readyEmail({
      hubName: "Floyd Civic Hub",
      pageUrl: `${HUB}/roundup/2026-12-17`,
      sections: buildSections([item("proposal", "A <b>")], []),
      shareText: "TEXT",
      places: parsePlaces("Group | https://www.facebook.com/groups/1"),
    });
    expect(email.subject).toBe("Floyd Civic Hub: this roundup is ready to share");
    expect(email.text).toContain("TEXT");
    expect(email.text).toContain("- Group: https://www.facebook.com/groups/1");
    expect(email.html).toContain('<a href="https://www.facebook.com/groups/1">Group</a>');
  });
});

describe("the job", () => {
  function deps(activity: PublicActivityItem[], soon: ClosingSoonItem[] = [], open: OpenItem[] = []): JobDeps & { store: ReturnType<typeof memoryStore>; sent: string[] } {
    const sent: string[] = [];
    return {
      host: {
        publicActivity: async () => ({ items: activity, cursor: null }),
        closingSoon: async () => soon,
        openItems: async () => open,
      },
      store: memoryStore(),
      timeZone: TZ,
      interval: "weekly",
      day: "thu",
      announce: async (issue) => {
        sent.push(issue.id);
        return 1;
      },
      sent,
    };
  }
  const thu9 = new Date("2026-12-17T14:00:00Z");

  it("makes the roundup on its day and emails the admins once", async () => {
    const d = deps([item("proposal", "Crosswalk")], [], [openItem("p_old", "Trail clean-up", "Project")]);
    expect(await runRoundupJob(d, thu9)).toEqual({ made: true, id: "2026-12-17", emailed: 1 });
    expect(await runRoundupJob(d, new Date("2026-12-17T15:00:00Z"))).toEqual({ made: false, skipped: "not due" });
    expect(d.sent).toEqual(["2026-12-17"]);
    expect(d.store.all[0].sections.open?.map((l) => l.title)).toEqual(["Trail clean-up"]);
  });

  it("makes nothing, and sends nothing, when nothing happened", async () => {
    const d = deps([]);
    expect(await runRoundupJob(d, thu9)).toEqual({ made: false, skipped: "nothing new" });
    expect(d.store.all).toHaveLength(0);
    expect(d.sent).toEqual([]);
  });

  it("Make one now replaces the same day's roundup and keeps its ticks", async () => {
    const d = deps([item("proposal", "Crosswalk")]);
    await makeRoundup(d, thu9);
    await d.store.markShared("2026-12-17", "group", "2026-12-17T15:00:00Z");
    const again = await makeRoundup(d, new Date("2026-12-17T18:00:00Z"));
    expect(d.store.all).toHaveLength(1);
    expect(again?.shared).toEqual({ group: "2026-12-17T15:00:00Z" });
  });
});

describe("its manifest", () => {
  it("is off until a hub switches it on, and owns only its own tables", () => {
    expect(ROUNDUP_MANIFEST.pluginSection?.defaultOn).toBe(false);
    expect(ROUNDUP_MANIFEST.tables.map((t) => t.name)).toEqual(["roundup_issues", "roundup_marks"]);
  });
});
