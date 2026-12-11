// "Your drafts" on My submissions (Dec 10 2026): GET /my-drafts lists the
// caller's unfinished drafts of every drafting kind, each with the form to
// finish it in; a draft nobody touched for 30 days is set aside; a draft
// behind a submission is not listed; POST /my-drafts/:type/:id/discard sets
// one aside, and only the owner's.
//
// LOCAL ONLY (backdates a draft's updated_at straight in the local stack).
// Needs a server (CIVIC_API_BASE).

import { beforeAll, describe, expect, it } from "vitest";
import { call } from "../fixtures/hostCall.js";
import { localRest, mintSession } from "../fixtures/adminSession.js";
import { checkedHashFor } from "../fixtures/codeOfConduct.js";
import pg from "pg";

const DB_URL = process.env.CIVIC_TEST_DATABASE_URL?.trim() || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
{
  const host = new URL(DB_URL).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") throw new Error(`myDrafts: refusing ${host}; local stack only.`);
}

const FLOYD = "floyd.civic.social";
const tag = Date.now().toString(36);

const KINDS = [
  { path: "/proposals/drafts", table: "proposal_drafts", type: "civic.proposal", form: "/propose/new?draft=" },
  { path: "/votes/drafts", table: "vote_drafts", type: "civic.vote", form: "/votes/new?draft=" },
  { path: "/projects/drafts", table: "project_drafts", type: "civic.project", form: "/projects/new?draft=" },
  { path: "/deliberations/drafts", table: "deliberation_drafts", type: "civic.polis_deliberation", form: "/deliberations/new?draft=" },
  { path: "/calendar/drafts", table: "calendar_drafts", type: "civic.event", form: "/events/new?draft=" },
];

interface Listed {
  id: string;
  process_type: string;
  type_label: string;
  title: string;
  updated_at: string;
  expires_at: string;
  path: string;
}

let owner = "";
let other = "";
/** The kinds mounted on this server (a local stack behind on catalog entries may lack Events; CI has them all). */
let live: typeof KINDS = [];

beforeAll(async () => {
  owner = await mintSession("floyd", `my-drafts-owner-${tag}@example.test`);
  other = await mintSession("floyd", `my-drafts-other-${tag}@example.test`);
  for (const k of KINDS) {
    if ((await call("GET", k.path, FLOYD, undefined, owner)).status === 200) live.push(k);
    else if (process.env.CI) throw new Error(`${k.path} is not mounted`);
  }
  expect(live.length).toBeGreaterThanOrEqual(4);
});

async function draft(kind: (typeof KINDS)[number], fields: Record<string, unknown>): Promise<string> {
  const created = await call("POST", kind.path, FLOYD, {}, owner);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = created.body.id as string;
  if (Object.keys(fields).length) {
    const patched = await call("PATCH", `${kind.path}/${id}`, FLOYD, fields, owner);
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
  }
  return id;
}

async function mine(token = owner): Promise<Listed[]> {
  const r = await call("GET", "/my-drafts", FLOYD, undefined, token);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body as Listed[];
}

describe("Your drafts", () => {
  it("lists every kind's unfinished drafts, each with its form, and only the owner's", async () => {
    const ids: Record<string, string> = {};
    for (const k of live) ids[k.type] = await draft(k, { title: `Half done ${k.type} ${tag}` });
    const blank = await draft(KINDS[0], {});

    const listed = await mine();
    for (const k of live) {
      const d = listed.find((x) => x.id === ids[k.type]);
      expect(d, k.type).toBeDefined();
      expect(d!.process_type).toBe(k.type);
      expect(d!.path).toBe(`${k.form}${ids[k.type]}`);
      expect(d!.type_label.length).toBeGreaterThan(0);
      const days = (Date.parse(d!.expires_at) - Date.parse(d!.updated_at)) / 86_400_000;
      expect(Math.round(days)).toBe(30);
    }
    // A form opened and left empty is not a draft worth listing.
    expect(listed.map((d) => d.id)).not.toContain(blank);

    expect((await mine(other)).map((d) => d.id)).not.toContain(ids["civic.proposal"]);
    expect((await call("GET", "/my-drafts", FLOYD)).status).toBe(401);
  });

  it("sets aside a draft untouched for 30 days", async () => {
    const k = KINDS[0];
    const id = await draft(k, { title: `Old ${tag}` });
    // The updated_at trigger would stamp now: backdate with triggers off.
    const db = new pg.Client({ connectionString: DB_URL });
    await db.connect();
    try {
      await db.query("SET session_replication_role = replica");
      await db.query(`UPDATE ${k.table} SET updated_at = NOW() - INTERVAL '31 days' WHERE id = $1`, [id]);
    } finally {
      await db.end();
    }
    expect((await mine()).map((d) => d.id)).not.toContain(id);
    expect((await call("GET", `${k.path}/${id}`, FLOYD, undefined, owner)).body.status).toBe("abandoned");
  });

  it("does not list a draft behind a submission", async () => {
    const k = KINDS[0];
    const text = { title: `Submitted ${tag}`, description: `Description of submitted ${tag}.` };
    const id = await draft(k, text);
    await localRest(`${k.table}?id=eq.${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        last_review_result: [{ severity: "soft", check_unavailable: true, message: "could not run" }],
        draft_modified_since_review: false,
        coc_checked_hash: checkedHashFor(text),
      }),
    });
    const sub = await call("POST", `${k.path}/${id}/submit`, FLOYD, {}, owner);
    expect(sub.status, JSON.stringify(sub.body)).toBe(201);
    expect((await mine()).map((d) => d.id)).not.toContain(id);
  });

  it("discards the owner's draft, and nobody else's", async () => {
    const k = KINDS[1];
    const id = await draft(k, { title: `Discard me ${tag}` });
    const path = `/my-drafts/${k.type}/${id}/discard`;
    expect((await call("POST", path, FLOYD, {}, other)).status).toBe(404);
    expect((await mine()).map((d) => d.id)).toContain(id);
    expect((await call("POST", path, FLOYD, {}, owner)).status).toBe(200);
    expect((await mine()).map((d) => d.id)).not.toContain(id);
    expect((await call("POST", path, FLOYD, {}, owner)).status).toBe(404);
  });
});
