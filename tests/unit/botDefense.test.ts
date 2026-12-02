// Bot defense on the public forms (src/services/botDefense.ts): throwaway
// addresses, and Cloudflare Turnstile's check with its off switch and its
// let-through when Cloudflare cannot be reached.

import { afterEach, describe, expect, it, vi } from "vitest";
import { checkTurnstile, isThrowawayEmail, turnstileSiteKey } from "../../src/services/botDefense.js";

describe("throwaway addresses", () => {
  it("are recognised by domain, and by any subdomain of one", () => {
    expect(isThrowawayEmail("someone@mailinator.com")).toBe(true);
    expect(isThrowawayEmail("Someone@YOPMAIL.COM")).toBe(true);
    expect(isThrowawayEmail("someone@inbox.mailinator.com")).toBe(true);
    expect(isThrowawayEmail("someone@guerrillamail.com.")).toBe(true);
  });

  it("leave everyday providers and local domains alone", () => {
    for (const email of [
      "resident@gmail.com",
      "resident@yahoo.com",
      "resident@outlook.com",
      "resident@hotmail.com",
      "resident@icloud.com",
      "resident@proton.me",
      "resident@aol.com",
      "clerk@floydcova.gov",
      "someone@example.test",
    ]) {
      expect(isThrowawayEmail(email), email).toBe(false);
    }
  });

  it("does not match a listed name in the middle of a domain", () => {
    expect(isThrowawayEmail("a@mailinator.com.example.org")).toBe(false);
    expect(isThrowawayEmail("no-at-sign")).toBe(false);
  });
});

describe("Turnstile's check", () => {
  const saved = { site: process.env.TURNSTILE_SITE_KEY, secret: process.env.TURNSTILE_SECRET_KEY };
  afterEach(() => {
    process.env.TURNSTILE_SITE_KEY = saved.site ?? "";
    process.env.TURNSTILE_SECRET_KEY = saved.secret ?? "";
    vi.restoreAllMocks();
  });
  function on() {
    process.env.TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
    process.env.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
  }
  const answer = (status: number, body: unknown) => async () => ({ ok: status < 400, status, json: async () => body });

  it("is off unless both keys are set, and then lets everything through", async () => {
    process.env.TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
    process.env.TURNSTILE_SECRET_KEY = "";
    expect(turnstileSiteKey()).toBeNull();
    const fetch = vi.fn();
    expect(await checkTurnstile(undefined, "10.0.0.1", fetch)).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses a missing token without asking Cloudflare", async () => {
    on();
    const fetch = vi.fn();
    expect(await checkTurnstile(undefined, "10.0.0.1", fetch)).toBe(false);
    expect(await checkTurnstile("", "10.0.0.1", fetch)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("passes a token Cloudflare accepts, with the secret and the visitor's IP", async () => {
    on();
    let body = new URLSearchParams();
    const fetch = async (_url: string, init: { body: URLSearchParams }) => {
      body = init.body;
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    };
    expect(await checkTurnstile("good-token", "10.0.0.1", fetch)).toBe(true);
    expect(body.get("response")).toBe("good-token");
    expect(body.get("remoteip")).toBe("10.0.0.1");
    expect(body.get("secret")).toBe(process.env.TURNSTILE_SECRET_KEY);
  });

  it("refuses a token Cloudflare rejects (wrong, expired or reused)", async () => {
    on();
    expect(await checkTurnstile("used", "10.0.0.1", answer(200, { success: false, "error-codes": ["timeout-or-duplicate"] }))).toBe(false);
  });

  it("lets the form through when Cloudflare is down or our secret is wrong", async () => {
    on();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await checkTurnstile("t", "10.0.0.1", answer(503, {}))).toBe(true);
    expect(await checkTurnstile("t", "10.0.0.1", async () => { throw new Error("timeout"); })).toBe(true);
    expect(await checkTurnstile("t", "10.0.0.1", answer(200, { success: false, "error-codes": ["invalid-input-secret"] }))).toBe(true);
  });
});
