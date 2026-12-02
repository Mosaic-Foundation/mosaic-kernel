// Bot defense on the public forms (src/services/botDefense.ts; Floyd launch
// gate, Dec 2 2026): the waitlist and feedback forms have an hourly limit,
// shared by every server instance, and throwaway inboxes cannot ask for a
// sign-in code or join the waitlist. Turnstile is off here (no keys), so the
// forms work without a token, as on any deployment without the keys.
// One live hub, made through the operator API and archived in afterAll.
// Needs the local stack.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { call } from "../fixtures/hostCall.js";
import { freshTestIp } from "../fixtures/helpers.js";
import { createHub, archiveHub } from "../fixtures/operator.js";
import { FORM_LIMITS } from "../../src/services/botDefense.js";

const run = Date.now().toString(36);
const SLUG = `bot-${run}`;
const HOST = `${SLUG}.localhost`;

beforeAll(async () => {
  const res = await createHub({
    slug: SLUG,
    name: `Bot Defense ${run}`,
    hostname: HOST,
    admin_email: `bot-admin-${run}@example.test`,
    jurisdiction_name: "Example County, Ohio",
    jurisdiction_custom: true,
    jurisdiction_type: "county",
    mode: "live",
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
});

afterAll(async () => {
  await archiveHub(SLUG);
});

describe("the waitlist form", () => {
  it("takes the hour's sends from one network, then refuses with a time", async () => {
    const ip = freshTestIp();
    for (let i = 0; i < FORM_LIMITS.waitlist.ip; i++) {
      const ok = await call("POST", "/waitlist", HOST, { email: `wl-ip-${i}-${run}@example.test` }, undefined, ip);
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    }
    const refused = await call("POST", "/waitlist", HOST, { email: `wl-ip-x-${run}@example.test` }, undefined, ip);
    expect(refused.status).toBe(429);
    expect(refused.body.error).toMatch(/Try again after/);
    // Another network is unaffected.
    expect((await call("POST", "/waitlist", HOST, { email: `wl-ip-y-${run}@example.test` })).status).toBe(200);
  });

  it("limits one address however many networks it comes from", async () => {
    const email = `wl-addr-${run}@example.test`;
    for (let i = 0; i < FORM_LIMITS.waitlist.email; i++) {
      expect((await call("POST", "/waitlist", HOST, { email })).status).toBe(200);
    }
    expect((await call("POST", "/waitlist", HOST, { email })).status).toBe(429);
  });

  it("refuses a throwaway inbox", async () => {
    const res = await call("POST", "/waitlist", HOST, { email: `wl-${run}@mailinator.com` });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("throwaway_email");
  });

  it("still answers a filled honeypot as a success, without counting it", async () => {
    const ip = freshTestIp();
    for (let i = 0; i < FORM_LIMITS.waitlist.ip + 2; i++) {
      const res = await call("POST", "/waitlist", HOST, { email: `wl-hp-${i}-${run}@example.test`, website: "spam.example" }, undefined, ip);
      expect(res.status).toBe(200);
    }
  });
});

describe("the feedback form", () => {
  it("takes the hour's sends from one network, then refuses", async () => {
    const ip = freshTestIp();
    for (let i = 0; i < FORM_LIMITS.feedback.ip; i++) {
      const ok = await call("POST", "/feedback", HOST, { category: "general", message: `Bot defense ${i} (${run})` }, undefined, ip);
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    }
    const refused = await call("POST", "/feedback", HOST, { category: "general", message: `One too many (${run})` }, undefined, ip);
    expect(refused.status).toBe(429);
  });
});

describe("asking for a sign-in code", () => {
  it("refuses a throwaway inbox", async () => {
    const res = await call("POST", "/auth/request-code", HOST, { email: `signin-${run}@yopmail.com` });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("throwaway_email");
  });

  it("works for an everyday address without a Turnstile token when the check is off", async () => {
    const res = await call("POST", "/auth/request-code", HOST, { email: `signin-${run}@example.test` });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
});
