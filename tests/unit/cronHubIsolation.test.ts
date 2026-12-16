import type { HubJobSpec } from "../../src/jobs/registry.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * One cron pass, two hubs: each reads its own sources and nobody else's.
 *
 * The resolver tests (newsSync.test.ts, meetingSummaryHubConfig.test.ts) prove
 * a hub's configuration is its own. This proves the CRON uses it that way end
 * to end: the handler enters each hub's scope in turn, fetches only that hub's
 * feed and meetings page, stamps that hub's jurisdiction and author on what it
 * creates, and sends a failure alert to that hub's admins — not Floyd's, which
 * before 2026-09-24 was where every one of those values came from.
 *
 * Network, database, model and mail are stubbed; nothing leaves the process.
 */

import {
  ATHENS_HUB,
  ATHENS_MEETINGS_URL,
  ATHENS_NEWS_FEED_URL,
  ATHENS_SETTINGS,
  FLOYD_HUB,
  FLOYD_MEETINGS_URL,
  FLOYD_NEWS_FEED_URL,
  FLOYD_SETTINGS,
  PLUGIN_ENV_FALLBACKS,
} from "../fixtures/hubs/index.js";
import { wixBlogFeed } from "../fixtures/hubs/wix-blog-feed.js";

const ATHENS_ADMIN = "admin@athens.example";
const FLOYD_ADMIN = "admin@floyd.example";

const SETTINGS: Record<string, Record<string, string>> = {
  floyd: { ...FLOYD_SETTINGS, "people.admin_emails": JSON.stringify([FLOYD_ADMIN]) },
  athens: { ...ATHENS_SETTINGS, "people.admin_emails": JSON.stringify([ATHENS_ADMIN]) },
};

const fetched: string[] = [];
const created: Array<Record<string, unknown>> = [];
const mail: Array<{ to: string | string[]; subject: string }> = [];

vi.mock("../../src/db/hubs.js", () => ({
  listActiveHubs: async () => [FLOYD_HUB, ATHENS_HUB],
  getHubBySlug: async (slug: string) =>
    ({ floyd: FLOYD_HUB, athens: ATHENS_HUB } as Record<string, unknown>)[slug] ?? null,
}));

vi.mock("../../src/db/hubSettingsStore.js", async (orig) => ({
  ...(await orig<typeof import("../../src/db/hubSettingsStore.js")>()),
  fetchHubSettings: async (hubId: string) => SETTINGS[hubId] ?? {},
}));

vi.mock("../../src/utils/http.js", () => {
  const record = (url: string) => {
    fetched.push(url);
  };
  return {
    fetchXml: async (url: string) => {
      record(url);
      // A feed that cannot be read (several feeds, 2026-12-01).
      if (url.includes("broken.example")) throw new Error("stubbed: feed unreachable");
      return wixBlogFeed(new URL(url).origin);
    },
    // Every meeting source is unreachable here, so discovery comes back empty
    // and the run raises its "found no meetings" alert — which is what lets
    // this test see who the alert goes to.
    fetchHtml: async (url: string) => {
      record(url);
      throw new Error("stubbed: no network");
    },
    fetchJson: async (url: string) => {
      record(url);
      throw new Error("stubbed: no network");
    },
    fetchPdf: async () => {
      throw new Error("stubbed: no network");
    },
  };
});

vi.mock("../../src/utils/email.js", () => ({
  sendEmail: async (input: { to: string | string[]; subject: string }) => {
    mail.push({ to: input.to, subject: input.subject });
    return { ok: true };
  },
}));

vi.mock("../../src/utils/anthropic.js", () => ({
  DEFAULT_MODEL: "stub-model",
  callClaude: async () => ({ text: "A stub paraphrase.", model: "stub-model" }),
}));

// What News Sync already copied in (its own type, live and archived): none here.
vi.mock("../../src/services/processService.js", async () => {
  const { defaultJurisdiction } = await import("../../src/config/hub.js");
  return {
    getAllProcesses: async () => [],
    getArchivedProcesses: async () => [],
    getSampleProcessIds: async () => new Set<string>(),
    getProcess: async () => null,
    archiveProcess: async () => undefined,
    saveProcessState: async () => undefined,
    createProcess: async (input: Record<string, unknown>) => {
      // A News item's state as its handler builds it, so the job's publish
      // after the create sees a real one.
      const { createNewsState } = await import("../../packages/civic.news_sync/state.js");
      const record = {
        ...input,
        ...((input.definition as { type?: string } | undefined)?.type === "civic.news"
          ? { state: createNewsState(input.state as Record<string, unknown>) }
          : {}),
        id: `proc_${created.length + 1}`,
        hubId: "civic-hub-local",
        // The kernel's create stamps the hub in scope's place.
        jurisdiction: input.jurisdiction ?? defaultJurisdiction(),
        status: "active",
      };
      created.push(record);
      return record;
    },
  };
});

vi.mock("../../src/events/eventEmitter.js", () => ({
  emitEvent: async () => ({}),
}));

vi.mock("../../src/services/feedHealth.js", () => ({
  findBrokenPublications: async () => [],
}));

// The job run log (job_runs) is written after every run; keep it in memory so
// this file never reaches a database, whatever the shell's environment.
vi.mock("../../src/services/jobRuns.js", () => ({
  recordJobRun: async () => undefined,
  jobProblemsSince: async () => [],
  latestJobRuns: async () => ({}),
}));

const { jobById } = await import("../../src/jobs/registry.js");
const { jobRunners } = await import("../../src/jobs/runners.js");
const JOB_RUNNERS = jobRunners();
const { runJobAcrossHubs } = await import("../../src/jobs/runJob.js");

/** One pass of a registry job, as its route would run it. */
async function runJob(id: string, onlyHub: string | null = null, now: Date = new Date()) {
  const report = await runJobAcrossHubs((jobById(id) as HubJobSpec), JOB_RUNNERS[id], {
    now,
    force: false,
    onlyHub,
  });
  if ("error" in report) throw new Error(report.error);
  return { status: report.status, body: { hubs: report.hubs } };
}

beforeEach(() => {
  process.env.CRON_SECRET = "test-cron-secret";
  process.env.ANTHROPIC_API_KEY = "stub-key";
  for (const name of PLUGIN_ENV_FALLBACKS) delete process.env[name];
  fetched.length = 0;
  created.length = 0;
  mail.length = 0;
});

describe("news sync — one pass, each hub its own feed", () => {
  it("fetches each hub's feed once, and files each post under its own hub", async () => {
    const out = await runJob("news_sync");

    expect(out.status).toBe(200);
    expect(fetched).toEqual([FLOYD_NEWS_FEED_URL, ATHENS_NEWS_FEED_URL]);

    const athens = created.filter((c) =>
      String((c.state as { source?: { share_url?: string } }).source?.share_url).includes("athens.example"),
    );
    const floyd = created.filter((c) =>
      String((c.state as { source?: { share_url?: string } }).source?.share_url).includes("floydcova.gov"),
    );
    expect(athens).toHaveLength(2);
    expect(floyd).toHaveLength(2);

    for (const c of [...athens, ...floyd]) {
      // News items of their own (2026-11-18), not announcements.
      expect((c.definition as { type: string }).type).toBe("civic.news");
    }
    for (const c of athens) {
      expect(c.jurisdiction).toBe("us-va-athens");
      expect((c.state as { source: { label?: string } }).source.label).toBe("Town of Athens Government");
      expect(JSON.stringify(c)).not.toMatch(/floyd/i);
    }
    for (const c of floyd) {
      expect(c.jurisdiction).toBe("us-va-floyd");
      // From the hub's own government, under the default pill (packages/civic.news_sync/state.ts).
      expect((c.state as { source: { label?: string; pill?: string } }).source).toMatchObject({
        label: "Floyd County Government",
        pill: "News",
      });
    }
  });

  it("runs with Announcements switched off: News Sync needs nothing else (2026-11-18)", async () => {
    const saved = SETTINGS.athens;
    SETTINGS.athens = { ...saved, "plugin.announcement.enabled": "false", "plugin.news_sync.pill_label": "Town news" };
    try {
      await runJob("news_sync", "athens");
    } finally {
      SETTINGS.athens = saved;
    }
    expect(fetched).toEqual([ATHENS_NEWS_FEED_URL]);
    expect(created).toHaveLength(2);
    for (const c of created) expect((c.state as { source: { pill?: string } }).source.pill).toBe("Town news");
  });

  it("runs only the named hub with ?hub=", async () => {
    const out = await runJob("news_sync", "athens");
    expect(out.status).toBe(200);
    expect(fetched).toEqual([ATHENS_NEWS_FEED_URL]);
    expect(Object.keys((out.body as { hubs: object }).hubs)).toEqual(["athens"]);
  });
});

describe("news sync — several feeds on one hub (2026-12-01)", () => {
  const SCHOOLS_FEED = "https://www.schools.example/blog-feed.xml";
  const BROKEN_FEED = "https://www.broken.example/blog-feed.xml";
  const feeds = (extra: Record<string, string> = {}) => ({
    ...ATHENS_SETTINGS,
    "people.admin_emails": JSON.stringify([ATHENS_ADMIN]),
    "plugin.news_sync.connector": "",
    "plugin.news_sync.source_url": "",
    "plugin.news_sync.feeds": JSON.stringify([
      { id: "feed-1", connector: "wix-cms", source_url: ATHENS_NEWS_FEED_URL },
      { id: "feed-broken", connector: "wix-cms", source_url: BROKEN_FEED },
      { id: "feed-schools", connector: "wix-cms", source_url: SCHOOLS_FEED },
    ]),
    "plugin.news_sync.feed_labels": JSON.stringify([
      { id: "feed-1", from_label: "", pill_label: "" },
      { id: "feed-broken", from_label: "Nobody", pill_label: "Broken" },
      { id: "feed-schools", from_label: "Athens Schools", pill_label: "Schools" },
    ]),
    ...extra,
  });

  async function runAthens(settings: Record<string, string>) {
    const saved = SETTINGS.athens;
    SETTINGS.athens = settings;
    try {
      return await runJob("news_sync", "athens");
    } finally {
      SETTINGS.athens = saved;
    }
  }

  it("reads every feed in turn; one that cannot be read does not stop the others", async () => {
    const out = await runAthens(feeds());
    expect(out.status).toBe(200);
    // The broken feed is tried as a feed, then as a page (./sync/discover.ts); nothing else is fetched for it.
    expect(fetched).toEqual([ATHENS_NEWS_FEED_URL, BROKEN_FEED, BROKEN_FEED, SCHOOLS_FEED]);
    expect(created).toHaveLength(4);

    const sources = created.map((c) => (c.state as { source: { feed?: string; label?: string; pill?: string; share_url: string } }).source);
    const town = sources.filter((s) => s.share_url.includes("athens.example"));
    const schools = sources.filter((s) => s.share_url.includes("schools.example"));
    expect(town).toHaveLength(2);
    expect(schools).toHaveLength(2);
    // Each post carries its own feed and that feed's labels.
    for (const s of town) expect(s).toMatchObject({ feed: "feed-1", label: "Town of Athens Government", pill: "News" });
    for (const s of schools) expect(s).toMatchObject({ feed: "feed-schools", label: "Athens Schools", pill: "Schools" });

    const body = (out.body as { hubs: Record<string, { created: number; feeds: Array<Record<string, unknown>> }> }).hubs.athens!;
    expect(body.created).toBe(4);
    expect(body.feeds.map((f) => [f.number, f.created, f.feed_url ?? null])).toEqual([
      [1, 2, ATHENS_NEWS_FEED_URL],
      [2, 0, null],
      [3, 2, SCHOOLS_FEED],
    ]);
    expect(body.feeds[1]!.error).toMatch(/^Could not open that address/);
  });

  it("applies the per-run cap to each feed on its own", async () => {
    await runAthens(feeds({ "plugin.news_sync.max_per_run": "1" }));
    expect(created).toHaveLength(2);
    expect(created.map((c) => (c.state as { source: { feed?: string } }).source.feed)).toEqual(["feed-1", "feed-schools"]);
  });

  it("fails the run only when no feed could run", async () => {
    const out = await runAthens({
      ...ATHENS_SETTINGS,
      "plugin.news_sync.connector": "",
      "plugin.news_sync.source_url": "",
      "plugin.news_sync.feeds": JSON.stringify([{ id: "feed-broken", connector: "wix-cms", source_url: BROKEN_FEED }]),
    });
    expect(out.status).toBe(500);
    expect(created).toHaveLength(0);
  });
});

describe("meeting summaries — one pass, each hub its own source and admins", () => {
  it("reads only Athens's page for Athens, and alerts Athens's admins alone", async () => {
    await runJob("meeting_summary", "athens");
    await new Promise((r) => setTimeout(r, 0)); // the alert is sent after the response

    expect(fetched.length).toBeGreaterThan(0);
    for (const url of fetched) {
      expect(url.startsWith(new URL(ATHENS_MEETINGS_URL).origin)).toBe(true);
    }
    expect(fetched.join()).not.toMatch(/floyd/i);

    expect(mail).toHaveLength(1);
    expect([mail[0].to].flat()).toEqual([ATHENS_ADMIN]);
  });

  it("gives each hub its own run in a full pass", async () => {
    // Outside the morning's runs, as when started by hand: every hub runs.
    const out = await runJob("meeting_summary", null, new Date("2026-12-17T15:00:00Z"));
    await new Promise((r) => setTimeout(r, 0));

    const floydFetches = fetched.filter((u) => u.startsWith(new URL(FLOYD_MEETINGS_URL).origin));
    const athensFetches = fetched.filter((u) => u.startsWith(new URL(ATHENS_MEETINGS_URL).origin));
    expect(floydFetches.length).toBeGreaterThan(0);
    expect(athensFetches.length).toBeGreaterThan(0);
    expect(Object.keys((out.body as { hubs: object }).hubs).sort()).toEqual(["athens", "floyd"]);

    // Athens's run fails (its page is stubbed out) and tells Athens's admins
    // alone; Floyd's finds nothing new and has nothing to tell.
    const recipients = mail.map((m) => [m.to].flat().join(","));
    expect(recipients).toEqual([ATHENS_ADMIN]);
  });
  it("runs each hub only in its own run of the morning", async () => {
    const { hubSlot } = await import("../../src/jobs/schedule.js");
    // The morning is "*/10 11-12 * * *": run n starts at 11:00 + 10n minutes UTC.
    const runAt = (n: number) => new Date(Date.UTC(2026, 11, 17, 11, n * 10));
    const ran = async (n: number) =>
      Object.entries((await runJob("meeting_summary", null, runAt(n))).body.hubs)
        .filter(([, body]) => (body as { skipped?: boolean }).skipped !== true)
        .map(([hub]) => hub)
        .sort();
    const floyd = hubSlot("floyd", 12);
    const athens = hubSlot("athens", 12);
    expect(await ran(floyd)).toEqual(floyd === athens ? ["athens", "floyd"] : ["floyd"]);
    const other = Array.from({ length: 12 }, (_, n) => n).find((n) => n !== floyd && n !== athens)!;
    expect(await ran(other)).toEqual([]);
  });
});
