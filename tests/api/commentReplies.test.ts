/**
 * Replies to comments (2026-12-24) — integration check.
 *
 * Against a real server and database:
 *   - anyone signed in can reply to a comment on a proposal; the reply comes
 *     back with reply_to set to the comment it answers;
 *   - a reply to a reply goes under the top-level comment (one level deep);
 *   - a reply to a comment on another item is refused;
 *   - the proposal's author's comments carry author_is_creator, nobody
 *     else's, signed in or not, and no author ids reach non-admins.
 *
 * Runs in both CI API passes (needs the local stack and a server).
 */

import { describe, it, expect, beforeAll } from "vitest";
import { call } from "../fixtures/hostCall.js";
import { mintSession } from "../fixtures/adminSession.js";
import { BETA } from "../../kit/conformance/src/driver.js";
import { liveProposal } from "../fixtures/liveProcess.js";

const FLOYD = BETA.host;

interface Row {
  id: string;
  author_id: string;
  body: string;
  reply_to?: string | null;
  author_is_creator?: boolean;
}

describe("comment replies", () => {
  let authorToken: string;
  let otherToken: string;
  let proposalId: string;
  let otherProposalId: string;
  let commentId: string;

  beforeAll(async () => {
    const run = Date.now().toString(36);
    authorToken = await mintSession("floyd", `replies-author-${run}@example.test`);
    otherToken = await mintSession("floyd", `replies-other-${run}@example.test`);
    await call("PATCH", "/auth/me", FLOYD, { full_name: "Replies Author" }, authorToken);
    await call("PATCH", "/auth/me", FLOYD, { full_name: "Replies Other" }, otherToken);
    proposalId = await liveProposal(FLOYD, authorToken, `Replies integration ${run}`, "comment replies fixture");
    otherProposalId = await liveProposal(FLOYD, authorToken, `Replies elsewhere ${run}`, "comment replies fixture");
    const posted = await call("POST", `/process/${proposalId}/input`, FLOYD, { body: "Where would it go?" }, otherToken);
    expect(posted.status).toBe(201);
    commentId = (posted.body as Row).id;
  });

  it("takes a reply and files it under the comment", async () => {
    const res = await call("POST", `/process/${proposalId}/input`, FLOYD, { body: "The north corner.", reply_to: commentId }, authorToken);
    expect(res.status).toBe(201);
    expect((res.body as Row).reply_to).toBe(commentId);
  });

  it("files a reply to a reply under the top-level comment", async () => {
    const list = (await call("GET", `/process/${proposalId}/input`, FLOYD, undefined, otherToken)).body as Row[];
    const firstReply = list.find((r) => r.reply_to === commentId)!;
    const res = await call("POST", `/process/${proposalId}/input`, FLOYD, { body: "Doesn't that flood?", reply_to: firstReply.id }, otherToken);
    expect(res.status).toBe(201);
    expect((res.body as Row).reply_to).toBe(commentId);
  });

  it("refuses a reply to a comment on another item", async () => {
    const res = await call("POST", `/process/${otherProposalId}/input`, FLOYD, { body: "Wrong page.", reply_to: commentId }, otherToken);
    expect(res.status).toBe(404);
  });

  it("marks the proposal author's comments Author, for members and the public alike", async () => {
    for (const token of [otherToken, undefined]) {
      const list = (await call("GET", `/process/${proposalId}/input`, FLOYD, undefined, token)).body as Row[];
      const byAuthor = list.find((r) => r.body === "The north corner.")!;
      const byOther = list.find((r) => r.body === "Where would it go?")!;
      expect(byAuthor.author_is_creator).toBe(true);
      expect(byOther.author_is_creator).toBe(false);
      expect(list.every((r) => r.author_id === "")).toBe(true);
    }
  });
});
