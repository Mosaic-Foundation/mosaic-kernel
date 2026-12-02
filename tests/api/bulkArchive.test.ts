// All content's bulk archive (Adam, 2026-12-02, cleanup before Floyd's launch):
// archiving an item archives its brief, so its results leave Outcomes; an
// archived event leaves the calendar (/events); a sample sends no notice; and
// the list no longer shows any of them. In-process on Athens, as
// archiveNotice.test.ts does.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localRest, localStack, mintSession } from "../fixtures/adminSession.js";

const LOCAL_JWT_SECRET = "super-secret-jwt-token-with-at-least-32-characters-long";
const LOCAL_PUBLISHABLE_KEY = "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const run = Date.now().toString(36);
const ids = {
  vote: `proc_bulk_vote_${run}`,
  brief: `proc_bulk_brief_${run}`,
  event: `proc_bulk_event_${run}`,
  sample: `proc_bulk_sample_${run}`,
  orphan: `proc_bulk_orphan_${run}`,
};

async function inProcess() {
  const { url, key } = localStack();
  process.env.SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = key;
  if (process.env.CIVIC_EXPECT_HUB_DB_MODE?.trim() === "hub_token") {
    process.env.CIVIC_HUB_MINTED_TOKEN = "true";
    process.env.CIVIC_HUB_SIGNING_KEY ??= LOCAL_JWT_SECRET;
    process.env.SUPABASE_PUBLISHABLE_KEY ??= LOCAL_PUBLISHABLE_KEY;
  } else {
    process.env.CIVIC_HUB_MINTED_TOKEN = "false";
  }
  const { getHubBySlug } = await import("../../src/db/hubs.js");
  const { fetchHubSettings } = await import("../../src/db/hubSettingsStore.js");
  const { runWithHub } = await import("../../src/config/hubContext.js");
  const hub = (await getHubBySlug("athens"))!;
  const settings = await fetchHubSettings("athens");
  return <T>(fn: () => Promise<T>) => runWithHub(hub, settings, fn);
}

async function userId(email: string): Promise<string> {
  await mintSession("athens", email);
  const [row] = (await localRest(`users?select=id&hub_id=eq.athens&email=eq.${encodeURIComponent(email)}`)) as Array<{ id: string }>;
  return row.id;
}

let creator = "";
let admin = "";
const start = new Date(Date.now() + 86_400_000).toISOString();
const end = new Date(Date.now() + 90_000_000).toISOString();

async function insert(id: string, type: string, status: string, state: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  await localRest("processes", {
    method: "POST",
    body: JSON.stringify({
      id, hub_id: "athens", type, title: `Bulk ${id}`, description: "d", status, created_by: creator, state, ...extra,
    }),
  });
}

function publishedBrief(source: string) {
  return {
    source_process_id: source,
    source_process_type: "civic.vote",
    publication_status: "published",
    published_at: new Date().toISOString(),
    content: { headline: "Results", participation_label: null },
  };
}

beforeAll(async () => {
  creator = await userId("admin+athens@example.test");
  admin = await userId(`bulk-archiver-${run}@example.test`);
  await insert(ids.vote, "civic.vote", "closed", {});
  await insert(ids.brief, "civic.brief", "finalized", publishedBrief(ids.vote));
  await insert(ids.event, "civic.event", "active", { start_time: start, end_time: end });
  await localRest("calendar_events", {
    method: "POST",
    body: JSON.stringify({
      hub_id: "athens", process_id: ids.event, title: `Bulk ${ids.event}`, start_time: start, end_time: end, location: {},
    }),
  });
  await insert(ids.sample, "civic.proposal", "active", {}, { is_sample: true });
  // A brief whose source was archived before bulk archive existed.
  await insert(ids.orphan, "civic.brief", "finalized", publishedBrief(`proc_bulk_missing_${run}`));
});

afterAll(async () => {
  await localRest(`calendar_events?process_id=eq.${ids.event}`, { method: "DELETE" });
  for (const id of Object.values(ids)) await localRest(`processes?id=eq.${id}`, { method: "DELETE" });
  const { installAdapters } = await import("../../src/adapters/index.js");
  const { fakeMail } = await import("../../src/adapters/fakes/mail.js");
  installAdapters({ mail: fakeMail() });
});

async function statusOf(id: string): Promise<string> {
  const [row] = (await localRest(`processes?select=status&id=eq.${id}`)) as Array<{ status: string }>;
  return row?.status;
}

describe("bulk archive", () => {
  it("lists every item that is not archived, with each source's brief and the orphaned briefs", async () => {
    const { listContent } = await import("../../src/services/contentCleanup.js");
    const inHub = await inProcess();
    const list = await inHub(() => listContent());
    const vote = list.items.find((i) => i.id === ids.vote);
    expect(vote?.brief_id).toBe(ids.brief);
    expect(list.items.find((i) => i.id === ids.sample)?.is_sample).toBe(true);
    expect(list.orphan_briefs).toContain(ids.orphan);
    expect(list.orphan_briefs).not.toContain(ids.brief);
  });

  it("archives the items and each one's brief, takes an event off the calendar, and emails nobody about a sample", async () => {
    const { installAdapters } = await import("../../src/adapters/index.js");
    const { fakeMail } = await import("../../src/adapters/fakes/mail.js");
    const mail = fakeMail({ configured: true });
    installAdapters({ mail });
    const { archiveMany, listContent } = await import("../../src/services/contentCleanup.js");
    const inHub = await inProcess();

    const result = await inHub(() => archiveMany([ids.vote, ids.event, ids.sample, ids.orphan], admin, "Cleanup before launch"));
    expect(result.failed).toEqual([]);
    expect(result.archived.sort()).toEqual([ids.event, ids.orphan, ids.sample, ids.vote].sort());
    expect(result.briefs).toEqual([ids.brief]);

    for (const id of Object.values(ids)) expect(await statusOf(id)).toBe("archived");
    const [cal] = (await localRest(`calendar_events?select=archived&process_id=eq.${ids.event}`)) as Array<{ archived: boolean }>;
    expect(cal.archived).toBe(true);

    // The running event's creator is told; the sample's is not.
    expect(mail.outbox.filter((m) => m.subject.includes(ids.sample))).toEqual([]);

    const list = await inHub(() => listContent());
    const shown = new Set(list.items.map((i) => i.id));
    for (const id of Object.values(ids)) expect(shown.has(id)).toBe(false);
    expect(list.orphan_briefs).not.toContain(ids.orphan);
  });

  it("reports an id it cannot archive and carries on", async () => {
    const { archiveMany } = await import("../../src/services/contentCleanup.js");
    const inHub = await inProcess();
    const result = await inHub(() => archiveMany([`proc_bulk_nothing_${run}`], admin, "Cleanup"));
    expect(result.archived).toEqual([]);
    expect(result.failed.map((f) => f.id)).toEqual([`proc_bulk_nothing_${run}`]);
  });
});
