// A job's "Run now" (2026-12-01; src/jobs/registry.ts manualRun): POST
// /admin/hub/jobs/:id/run runs the one job for the caller's hub through the
// cron's path, records it (Last run shows it), and allows one manual run per
// job per hub every five minutes. Only a job whose spec says manualRun (News
// Sync's); admins only. Athens has no news feed, so its run is a skip: nothing
// leaves the machine. Needs the local stack seeded as in CI and a server
// (CIVIC_API_BASE).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call } from "../fixtures/hostCall.js";
import { localRest, mintSession } from "../fixtures/adminSession.js";

const ATHENS = "athens.localhost";
let admin = "";
let resident = "";
let newsSyncBefore = "false";

async function setPlugins(values: Record<string, string>) {
  const res = await call("PUT", "/admin/hub/settings", ATHENS, { section: "plugins", values }, admin);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/** Athens's job runs of news_sync, so each test starts with no recent manual run. */
async function clearRuns() {
  await localRest("job_runs?hub_id=eq.athens&job_id=eq.news_sync", { method: "DELETE" });
}

beforeAll(async () => {
  admin = await mintSession("athens", "admin+athens@example.test");
  resident = await mintSession("athens", `resident+runnow${Date.now().toString(36)}@example.test`);
  newsSyncBefore = (await call("GET", "/hub-config", ATHENS)).body.settings["plugin.news_sync.enabled"] ?? "true";
  await setPlugins({ "plugin.news_sync.enabled": "true" });
  await clearRuns();
});

afterAll(async () => {
  await clearRuns();
  await setPlugins({ "plugin.news_sync.enabled": newsSyncBefore });
});

describe("Run now", () => {
  it("lists the button's words only on a job that allows it", async () => {
    const res = await call("GET", "/admin/hub/jobs/runs", ATHENS, undefined, admin);
    const jobs = res.body.jobs as Array<{ job_id: string; manual_run?: { label: string } }>;
    expect(jobs.find((j) => j.job_id === "news_sync")?.manual_run).toEqual({ label: "Run sync now" });
    expect(jobs.filter((j) => j.manual_run).map((j) => j.job_id)).toEqual(["news_sync"]);
  });

  it("is for admins only", async () => {
    expect((await call("POST", "/admin/hub/jobs/news_sync/run", ATHENS, {})).status).toBe(401);
    expect([401, 403]).toContain((await call("POST", "/admin/hub/jobs/news_sync/run", ATHENS, {}, resident)).status);
  });

  it("refuses a job that does not allow it, and one that does not exist", async () => {
    expect((await call("POST", "/admin/hub/jobs/digest/run", ATHENS, {}, admin)).status).toBe(404);
    expect((await call("POST", "/admin/hub/jobs/nope/run", ATHENS, {}, admin)).status).toBe(404);
  });

  it("runs it for this hub, and refuses another run within five minutes, saying when", async () => {
    // A run that records nothing (Athens has no feed) leaves no throttle, so
    // the throttle is seen through a recorded manual run.
    const first = await call("POST", "/admin/hub/jobs/news_sync/run", ATHENS, {}, admin);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.result).toMatchObject({ skipped: true });

    await localRest("job_runs", {
      method: "POST",
      body: JSON.stringify({
        hub_id: "athens", job_id: "news_sync", started_at: new Date(Date.now() - 2 * 60_000).toISOString(),
        finished_at: new Date(Date.now() - 2 * 60_000).toISOString(), status: "ok", summary: "1 new News item from 1 post",
        problems: [], details: { created: 1, manual: true },
      }),
    });
    const again = await call("POST", "/admin/hub/jobs/news_sync/run", ATHENS, {}, admin);
    expect(again.status).toBe(429);
    expect(again.body.error).toBe("Ran 2 minutes ago. Try again in 3 minutes.");

    // A run by the schedule does not hold the button back.
    await clearRuns();
    await localRest("job_runs", {
      method: "POST",
      body: JSON.stringify({
        hub_id: "athens", job_id: "news_sync", started_at: new Date().toISOString(), finished_at: new Date().toISOString(),
        status: "ok", summary: "Nothing new", problems: [], details: { created: 0 },
      }),
    });
    expect((await call("POST", "/admin/hub/jobs/news_sync/run", ATHENS, {}, admin)).status).toBe(200);
  });

  it("answers 404 while the plugin is switched off", async () => {
    await setPlugins({ "plugin.news_sync.enabled": "false" });
    try {
      expect((await call("POST", "/admin/hub/jobs/news_sync/run", ATHENS, {}, admin)).status).toBe(404);
    } finally {
      await setPlugins({ "plugin.news_sync.enabled": "true" });
    }
  });
});
