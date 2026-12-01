// What officials may do beyond responding to briefs (Adam, 2026-12-01):
//   - Announcements' "Allow officials to post announcements" (on by default):
//     off, an official can't post and /auth/me gives them no posting role,
//     while an admin still posts.
//   - Pinning's "Admins and officials": an official pins and the card says
//     so; a member still can't.
//
// Needs the local stack seeded as in CI and a server (CIVIC_API_BASE).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call } from "../fixtures/hostCall.js";
import { localRest, mintSession } from "../fixtures/adminSession.js";

const FLOYD = "floyd.civic.social";
const run = Date.now().toString(36);
const OFFICIAL = `official-post-${run}@example.test`;

let admin = "";
let official = "";
let resident = "";
let savedOfficials: Array<Record<string, unknown>> = [];
const made: string[] = [];

async function setPlugins(values: Record<string, string>) {
  const res = await call("PUT", "/admin/hub/settings", FLOYD, { section: "plugins", values }, admin);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

async function announce(token: string, title: string) {
  const res = await call("POST", "/announcement", FLOYD, { title, body: `Body of ${title}` }, token);
  if (res.status === 201) made.push(res.body.id as string);
  return res;
}

beforeAll(async () => {
  admin = await mintSession("floyd", "admin@example.test");
  const settings = await call("GET", "/admin/settings", FLOYD, undefined, admin);
  expect(settings.status, JSON.stringify(settings.body)).toBe(200);
  savedOfficials = settings.body.officials ?? [];
  const res = await call(
    "PATCH",
    "/admin/settings",
    FLOYD,
    { officials: [...savedOfficials, { email: OFFICIAL, official_type: "board_of_supervisors", official_title: "Board of Supervisors" }] },
    admin,
  );
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  official = await mintSession("floyd", OFFICIAL);
  resident = await mintSession("floyd", `official-post-resident-${run}@example.test`);
  await setPlugins({ "plugin.pinning.enabled": "true", "plugin.announcement.enabled": "true" });
}, 30_000);

afterAll(async () => {
  await setPlugins({ "plugin.announcement.officials_post": "true", "plugin.pinning.who": "admins" });
  await call("PATCH", "/admin/settings", FLOYD, { officials: savedOfficials }, admin);
  for (const id of made) await localRest(`processes?id=eq.${id}`, { method: "DELETE" });
});

describe("Allow officials to post announcements", () => {
  it("on by default: an official posts, and /auth/me says they may", async () => {
    expect((await call("GET", "/auth/me", FLOYD, undefined, official)).body.role).toBe("author");
    const res = await announce(official, `Official posts ${run}`);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  });

  it("off: an official can't post and has no posting role; their office still shows; an admin still posts", async () => {
    await setPlugins({ "plugin.announcement.officials_post": "false" });
    try {
      const me = (await call("GET", "/auth/me", FLOYD, undefined, official)).body;
      expect(me.role).toBeNull();
      expect(me.official_title).toBe("Board of Supervisors");
      const refused = await announce(official, `Refused ${run}`);
      expect(refused.status).toBe(403);
      expect(refused.body.code).toBe("officials_post_off");
      expect((await announce(admin, `Admin posts ${run}`)).status).toBe(201);
    } finally {
      await setPlugins({ "plugin.announcement.officials_post": "true" });
    }
  });
});

describe("Who may edit an announcement (Adam, 2026-12-01)", () => {
  it("an official edits their own; an admin may not edit it; an admin's post any admin may edit", async () => {
    const mine = await announce(official, `Official's own ${run}`);
    expect(mine.status, JSON.stringify(mine.body)).toBe(201);
    const id = mine.body.id as string;
    const byOfficial = await call("PATCH", `/announcement/${id}`, FLOYD, { title: `Edited by the official ${run}` }, official);
    expect(byOfficial.status, JSON.stringify(byOfficial.body)).toBe(200);
    const byAdmin = await call("PATCH", `/announcement/${id}`, FLOYD, { title: `Edited by an admin ${run}` }, admin);
    expect(byAdmin.status).toBe(403);
    expect(byAdmin.body.code).toBe("official_post");

    const adminPost = await announce(admin, `Admin's own ${run}`);
    expect(adminPost.status).toBe(201);
    const byOwner = await call("PATCH", `/announcement/${adminPost.body.id}`, FLOYD, { title: `Admin edited ${run}` }, admin);
    expect(byOwner.status, JSON.stringify(byOwner.body)).toBe(200);
    // A member may edit neither.
    expect((await call("PATCH", `/announcement/${adminPost.body.id}`, FLOYD, { title: "x" }, resident)).status).toBe(403);
    expect((await call("PATCH", `/announcement/${id}`, FLOYD, { title: "x" }, resident)).status).toBe(403);
  });
});

describe("Who can pin: Admins and officials", () => {
  it("an official pins and unpins; a member can't; the card says who may", async () => {
    const target = await announce(admin, `Pin by official ${run}`);
    expect(target.status).toBe(201);
    const id = target.body.id as string;
    await setPlugins({ "plugin.pinning.who": "officials" });
    try {
      expect((await call("GET", "/pins", FLOYD, undefined, official)).body.can_pin).toBe(true);
      expect((await call("GET", "/pins", FLOYD, undefined, resident)).body.can_pin).toBe(false);
      expect((await call("GET", "/pins", FLOYD, undefined, admin)).body.can_pin).toBe(true);
      expect((await call("POST", `/pins/${id}`, FLOYD, {}, resident)).status).toBe(403);
      expect((await call("POST", `/pins/${id}`, FLOYD, {}, official)).status).toBe(200);
      expect((await call("DELETE", `/pins/${id}`, FLOYD, undefined, official)).status).toBe(200);
    } finally {
      await setPlugins({ "plugin.pinning.who": "admins" });
    }
    expect((await call("POST", `/pins/${id}`, FLOYD, {}, official)).status).toBe(403);
  });
});
