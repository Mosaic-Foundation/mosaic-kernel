/**
 * Following (2026-12-24) — integration check.
 *
 * Against a real server and database:
 *   - a proposal's author follows it, and so does someone who comments on it,
 *     without pressing anything;
 *   - someone who never took part follows nothing until they press Follow;
 *   - Unfollow holds even after they comment again;
 *   - someone signed out follows nothing, and can't choose.
 *
 * Runs in both CI API passes (needs the local stack and a server).
 */

import { describe, it, expect, beforeAll } from "vitest";
import { call } from "../fixtures/hostCall.js";
import { mintSession } from "../fixtures/adminSession.js";
import { BETA } from "../../kit/conformance/src/driver.js";
import { liveProposal } from "../fixtures/liveProcess.js";

const FLOYD = BETA.host;
type State = { following: boolean; chosen: boolean };
const state = async (id: string, token?: string) =>
  (await call("GET", `/process/${id}/follow`, FLOYD, undefined, token)).body as State;

describe("following", () => {
  let author: string;
  let commenter: string;
  let bystander: string;
  let id: string;

  beforeAll(async () => {
    const run = Date.now().toString(36);
    author = await mintSession("floyd", `follows-author-${run}@example.test`);
    commenter = await mintSession("floyd", `follows-commenter-${run}@example.test`);
    bystander = await mintSession("floyd", `follows-bystander-${run}@example.test`);
    id = await liveProposal(FLOYD, author, `Follows integration ${run}`, "following fixture");
    await call("POST", `/process/${id}/input`, FLOYD, { body: "I'd use this." }, commenter);
  });

  it("follows what you made and what you commented on", async () => {
    expect(await state(id, author)).toEqual({ following: true, chosen: false });
    expect(await state(id, commenter)).toEqual({ following: true, chosen: false });
    expect(await state(id, bystander)).toEqual({ following: false, chosen: false });
  });

  it("Follow and Unfollow are the person's own, and Unfollow holds", async () => {
    expect((await call("PUT", `/process/${id}/follow`, FLOYD, { following: true }, bystander)).status).toBe(200);
    expect(await state(id, bystander)).toEqual({ following: true, chosen: true });
    await call("PUT", `/process/${id}/follow`, FLOYD, { following: false }, commenter);
    await call("POST", `/process/${id}/input`, FLOYD, { body: "Still keen." }, commenter);
    expect(await state(id, commenter)).toEqual({ following: false, chosen: true });
  });

  it("someone signed out follows nothing and can't choose", async () => {
    expect(await state(id)).toEqual({ following: false, chosen: false });
    expect((await call("PUT", `/process/${id}/follow`, FLOYD, { following: true })).status).toBe(401);
  });

  it("refuses an item that isn't there", async () => {
    expect((await call("PUT", `/process/proc_nope/follow`, FLOYD, { following: true }, bystander)).status).toBe(404);
  });
});
