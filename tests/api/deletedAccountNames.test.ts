/**
 * Deleting an account takes its name off what it posted (legal 1.6,
 * 2026-12-14). The Privacy Policy says a deleted account's comments show as
 * "Resident"; until now a comment's author_name snapshot outlived the account,
 * so signed-in members went on seeing the name.
 *
 * After DELETE /auth/me:
 *   - the stored comment has no author_name, and a signed-in member reading
 *     the thread gets none (the UI shows the hub's person label);
 *   - the review row of their submission keeps neither name nor address;
 *   - GET /events, which serves the append-only log, gives a member no name
 *     on the deleted account's events;
 *   - someone else's comment keeps its name.
 *
 * Runs in both CI API passes (needs the local stack and a server).
 */

import { beforeAll, describe, expect, it } from "vitest";
import { call } from "../fixtures/hostCall.js";
import { localRest, mintSession } from "../fixtures/adminSession.js";
import { BETA } from "../../kit/conformance/src/driver.js";
import { liveProposal } from "../fixtures/liveProcess.js";

const FLOYD = BETA.host;
const run = Date.now().toString(36);
const LEAVER = `Leaving Person ${run}`;
const STAYER = `Staying Person ${run}`;

interface CommentRow {
  id: string;
  author_name: string | null;
  body: string;
}

describe("a deleted account's name", () => {
  let leaver: string;
  let stayer: string;
  let leaverId: string;
  let proposalId: string;
  let leaverComment: string;
  let stayerComment: string;

  beforeAll(async () => {
    leaver = await mintSession("floyd", `leaver-${run}@example.test`);
    stayer = await mintSession("floyd", `stayer-${run}@example.test`);
    await call("PATCH", "/auth/me", FLOYD, { full_name: LEAVER }, leaver);
    await call("PATCH", "/auth/me", FLOYD, { full_name: STAYER }, stayer);
    const me = (await call("GET", "/auth/me", FLOYD, undefined, leaver)).body as { id?: string; user?: { id: string } };
    leaverId = (me.id ?? me.user?.id)!;
    expect(leaverId).toMatch(/^user_/);

    // The leaver's own submission (a review row with their name) ...
    proposalId = await liveProposal(FLOYD, leaver, `Deleted names ${run}`, "deleted-account fixture");
    // ... and a comment from each of them.
    const mine = await call("POST", `/process/${proposalId}/input`, FLOYD, { body: `From the leaver ${run}.` }, leaver);
    expect(mine.status, JSON.stringify(mine.body)).toBeLessThan(300);
    leaverComment = (mine.body as { id: string }).id;
    const theirs = await call("POST", `/process/${proposalId}/input`, FLOYD, { body: `From the stayer ${run}.` }, stayer);
    expect(theirs.status, JSON.stringify(theirs.body)).toBeLessThan(300);
    stayerComment = (theirs.body as { id: string }).id;

    // Before: the member sees the name, and it is stored.
    const before = await call("GET", `/process/${proposalId}/input`, FLOYD, undefined, stayer);
    expect((before.body as CommentRow[]).find((c) => c.id === leaverComment)?.author_name).toBe(LEAVER);
    const events = await call("GET", `/events?context=${proposalId}&page=true`, FLOYD, undefined, stayer);
    expect(JSON.stringify(events.body)).toContain(LEAVER);

    expect((await call("DELETE", "/auth/me", FLOYD, undefined, leaver)).status).toBeLessThan(300);
  });

  it("is cleared from the stored comment", async () => {
    const rows = (await localRest(`community_inputs?id=eq.${leaverComment}&select=author_name,author_id`)) as Array<{
      author_name: string | null;
      author_id: string;
    }>;
    expect(rows).toEqual([{ author_name: null, author_id: leaverId }]);
  });

  it("is not shown to a signed-in member, and someone else's name still is", async () => {
    const { status, body } = await call("GET", `/process/${proposalId}/input`, FLOYD, undefined, stayer);
    expect(status).toBe(200);
    const comments = body as CommentRow[];
    expect(comments.find((c) => c.id === leaverComment)?.author_name ?? null).toBeNull();
    expect(comments.find((c) => c.id === stayerComment)?.author_name).toBe(STAYER);
    expect(JSON.stringify(body)).not.toContain(LEAVER);
  });

  it("goes from their submission's review, with the address", async () => {
    const rows = (await localRest(
      `process_reviews?hub_id=eq.floyd&creator_id=eq.${leaverId}&select=creator_name,creator_email`,
    )) as Array<{ creator_name: string; creator_email: string }>;
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r).toEqual({ creator_name: "Resident", creator_email: "" });
  });

  it("is not on a member's /events, while the log itself is untouched", async () => {
    const asMember = await call("GET", `/events?context=${proposalId}&page=true`, FLOYD, undefined, stayer);
    expect(asMember.status).toBe(200);
    const raw = JSON.stringify(asMember.body);
    expect(raw).not.toContain(LEAVER);
    expect(raw).toContain(STAYER);
    // Append-only: the stored event still has it; only the serving scrubs it.
    const stored = (await localRest(
      `events?hub_id=eq.floyd&process_id=eq.${proposalId}&event_type=eq.civic.process.comment_added&select=data`,
    )) as Array<{ data: unknown }>;
    expect(JSON.stringify(stored)).toContain(LEAVER);
  });
});
