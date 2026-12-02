// Bot defense for the public forms (Floyd launch gate, Dec 2 2026): asking
// for a sign-in code, joining the waitlist, and sending feedback.
//
// Three layers, each usable alone:
//   1. Cloudflare Turnstile. The form carries a token from Turnstile's widget;
//      the server checks it with Cloudflare before doing anything else. On
//      only when TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are both set,
//      so local runs, tests and a deployment without keys work as before.
//      If Cloudflare cannot be reached (a timeout, a 5xx), the form goes
//      through and the miss is logged: an outage at Cloudflare must not stop
//      residents signing in on launch day. A wrong, missing or reused token
//      is refused.
//   2. Throwaway addresses (./disposableEmailDomains.ts): refused when
//      someone asks for a sign-in code or joins the waitlist. Subdomains
//      count (x.mailinator.com is mailinator.com).
//   3. Rate limits on the waitlist and feedback forms, in Postgres
//      (src/db/rateLimit.ts), so they hold across serverless instances.
//      Sign-in already has its own (src/modules/civic.auth/limits.ts).

import type { Request } from "express";
import { env } from "../config/env.js";
import { ForbiddenError, RateLimitedError, ValidationError } from "../errors/index.js";
import { HOUR_MS, retryAt, takeRateLimit, type RateLimitCheck } from "../db/rateLimit.js";
import { resolveTimeZone } from "../utils/hubTime.js";
import { clientIp } from "../utils/clientIp.js";
import { DISPOSABLE_EMAIL_DOMAINS } from "./disposableEmailDomains.js";
import { hubTimeZone } from "./hubTimeZone.js";

// --- Turnstile --------------------------------------------------------------

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const SITEVERIFY_TIMEOUT_MS = 5_000;

export const HUMAN_CHECK_FAILED = "Please finish the check that you're a person, then try again.";

/** The site key the browser renders Turnstile with, or null when the check is off. */
export function turnstileSiteKey(): string | null {
  return env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY ? env.TURNSTILE_SITE_KEY : null;
}

type Fetch = (url: string, init: { method: string; body: URLSearchParams; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * Is this Turnstile token good? True when the check is off, and when
 * Cloudflare could not be asked (logged). False for a missing, wrong,
 * expired or reused token.
 */
export async function checkTurnstile(token: unknown, ip: string, doFetch: Fetch = fetch as unknown as Fetch): Promise<boolean> {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!turnstileSiteKey() || !secret) return true;
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip && ip !== "unknown") body.set("remoteip", ip);
  try {
    const res = await doFetch(SITEVERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS) });
    if (!res.ok) {
      console.warn(`[bot-defense] Turnstile answered ${res.status}; letting the form through`);
      return true;
    }
    const data = (await res.json()) as { success?: unknown; "error-codes"?: unknown };
    if (data.success === true) return true;
    const codes = Array.isArray(data["error-codes"]) ? data["error-codes"].map(String) : [];
    // A bad secret is our misconfiguration, not the visitor's fault.
    if (codes.includes("invalid-input-secret") || codes.includes("missing-input-secret")) {
      console.error("[bot-defense] TURNSTILE_SECRET_KEY is wrong; letting the form through");
      return true;
    }
    return false;
  } catch (err) {
    console.warn(`[bot-defense] Turnstile unreachable (${err instanceof Error ? err.message : String(err)}); letting the form through`);
    return true;
  }
}

/** Refuse the request unless its Turnstile token is good (or the check is off). */
export async function requireHumanCheck(token: unknown, ip: string): Promise<void> {
  if (!(await checkTurnstile(token, ip))) {
    throw new ForbiddenError(HUMAN_CHECK_FAILED, "human_check_failed");
  }
}

// --- Throwaway addresses ----------------------------------------------------

export const THROWAWAY_EMAIL = "Please use your everyday email address. Temporary inbox addresses can't be used here.";

/** Is the address at a throwaway-inbox domain (or a subdomain of one)? */
export function isThrowawayEmail(email: string): boolean {
  const at = email.lastIndexOf("@");
  if (at < 0) return false;
  const parts = email.slice(at + 1).trim().toLowerCase().replace(/\.$/, "").split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    if (DISPOSABLE_EMAIL_DOMAINS.has(parts.slice(i).join("."))) return true;
  }
  return false;
}

/** Refuse a throwaway address. */
export function refuseThrowawayEmail(email: string): void {
  if (isThrowawayEmail(email)) throw new ValidationError(THROWAWAY_EMAIL, "throwaway_email");
}

// --- Rate limits on the public forms ----------------------------------------

/**
 * Per hour. Sized for a household or a library on one connection: a family
 * joining the waitlist together, a few feedback notes in a sitting. The IP
 * buckets are platform-wide, like sign-in's.
 */
export const FORM_LIMITS = {
  waitlist: { ip: 10, email: 3 },
  feedback: { ip: 10 },
} as const;

function clock(at: Date, timeZone: string): string {
  const zone = resolveTimeZone(timeZone);
  const t = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(at);
  return zone === "UTC" ? `${t} UTC` : t;
}

/** Count one send of a public form, or refuse with the time it can try again. */
export async function limitPublicForm(
  form: keyof typeof FORM_LIMITS,
  who: { ip: string; email?: string | null },
  timeZone: string,
): Promise<void> {
  const limits = FORM_LIMITS[form] as { ip: number; email?: number };
  const checks: RateLimitCheck[] = [{ scope: `form.${form}`, by: "ip", value: who.ip, limit: limits.ip, windowMs: HOUR_MS }];
  if (limits.email !== undefined && who.email) {
    checks.push({ scope: `form.${form}`, by: "email", value: who.email, limit: limits.email, windowMs: HOUR_MS });
  }
  const refused = await takeRateLimit(checks);
  if (!refused) return;
  const at = (await retryAt(refused)) ?? new Date(Date.now() + refused.windowMs);
  throw new RateLimitedError(`Too many tries from here. Try again after ${clock(at, timeZone)}.`, "rate_limited", {
    retryAfterSeconds: Math.max(1, Math.ceil((at.getTime() - Date.now()) / 1000)),
    extra: { retry_at: at.toISOString() },
  });
}

/**
 * The guard a public form runs first: Turnstile's token (the body's
 * `turnstile_token`), then the form's rate limit. A refused check does not
 * count against the limit. For a plugin's form too (the SDK exports it).
 */
export async function guardPublicForm(req: Request, form: keyof typeof FORM_LIMITS, email?: string | null): Promise<void> {
  const ip = clientIp(req);
  const body = (req.body ?? {}) as Record<string, unknown>;
  await requireHumanCheck(body.turnstile_token, ip);
  await limitPublicForm(form, { ip, email }, hubTimeZone());
}
