// The operator API over HTTP (./api.ts): POST /operator/rpc/<method> with
// { "args": [...] }, answered { "result": ... } or, refused, { error, code }
// with the refusal's status. The console (Mosaic-Foundation/mosaic-console) calls it.
//
// The credential is CIVIC_OPERATOR_TOKEN as a bearer. Unset: every path
// here answers 404, as if it did not exist; the console on the same
// deployment calls the hub in-process. Compared in constant time: unlike
// the cron secret, this one opens every hub's data.
//
// Mounted by src/app.ts before hub resolution: the operator API belongs to
// the deployment, not to any one hub, so it answers on any of its hostnames.
//
// Security audit 2026-11-14, H1 (Floyd launch gates, Adam 2026-12-02):
// - every call that presents the token is recorded by the hub itself
//   (operator_calls, src/db/operatorCalls.ts): method, hub, claimed actor,
//   caller's address, outcome, time. The console's log is the caller's word;
//   this one is not.
// - in production a token under 32 characters opens nothing: the API answers
//   503 and says why in the log, rather than run on a guessable key.

import { timingSafeEqual } from "node:crypto";
import express, { type Request, type Response, type Router } from "express";
import { env } from "../config/env.js";
import { CivicError } from "../errors/index.js";
import { logUnexpected, newRef } from "../http/route.js";
import { flushErrors } from "../utils/errorTracking.js";
import { isProductionRuntime } from "../config/devFlags.js";
import { recordOperatorCall, type OperatorCallRow } from "../db/operatorCalls.js";
import { clientIp } from "../utils/clientIp.js";
import { OPERATOR_METHODS, type OperatorApi, type OperatorMethod } from "./api.js";

/** Bodies are small JSON except a create form's and a catalog note; well under this. */
const BODY_LIMIT = "256kb";

/** The shortest operator token production accepts (the Fediverse secret's rule). */
export const MIN_TOKEN_LENGTH = 32;

/** Is the token too short to use here? Only production refuses one: local and CI runs use a short fixed token. */
export function tokenTooShort(token = env.CIVIC_OPERATOR_TOKEN, production = isProductionRuntime()): boolean {
  return Boolean(token) && production && token!.length < MIN_TOKEN_LENGTH;
}

/** Methods whose first argument is the hub they act on. */
const HUB_FIRST: ReadonlySet<OperatorMethod> = new Set<OperatorMethod>([
  "seedSamples",
  "addStarterWordcloud",
  "inviteAdmins",
  "handoffUrl",
  "hubSignInUrl",
  "getHub",
  "hubDetail",
  "planConfig",
  "applyConfig",
  "updateHandover",
  "updateAiLimits",
  "setLiveApproval",
  "planAdmins",
  "setAdmins",
  "refreshSamples",
  "archive",
  "unarchive",
  "exportHub",
  "hubAdminAudit",
]);

function str(v: unknown, max = 200): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
}

function strList(v: unknown, max = 20): string[] | null {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, max).map((x) => x.slice(0, 200)) : null;
}

/**
 * What the log keeps of one call: the hub it named, the actor it claimed,
 * and a few arguments worth having afterwards. Never the whole call (a
 * create form, a catalog note, signatures).
 */
export function describeCall(method: string, args: unknown[], result?: unknown): Pick<OperatorCallRow, "target_hub" | "actor" | "detail"> {
  const m = method as OperatorMethod;
  let target_hub = HUB_FIRST.has(m) ? str(args[0], 100) : null;
  let actor: string | null = null;
  let detail: Record<string, unknown> | null = null;
  switch (m) {
    case "createHub": {
      actor = str((args[1] as { updatedBy?: unknown } | undefined)?.updatedBy);
      const hub = (result as { hub?: { id?: unknown } } | undefined)?.hub;
      target_hub = str(hub?.id, 100) ?? str((args[0] as { slug?: unknown } | undefined)?.slug, 100);
      break;
    }
    case "addStarterWordcloud":
      actor = str(args[1]);
      break;
    case "inviteAdmins":
      detail = { emails: strList(args[1]) };
      break;
    case "handoffUrl":
      detail = { email: str(args[1]) };
      break;
    case "applyConfig":
      actor = str(args[2]);
      detail = { fields: args[1] && typeof args[1] === "object" ? Object.keys(args[1] as object).slice(0, 40) : null };
      break;
    case "updateHandover":
    case "updateAiLimits":
    case "exportHub":
      actor = str(args[m === "exportHub" ? 1 : 2]);
      break;
    case "setLiveApproval":
      detail = { approved: (args[1] as { approved?: unknown } | undefined)?.approved ?? null };
      break;
    case "setAdmins":
      actor = str(args[2]);
      detail = { admins: strList(args[1]) };
      break;
    case "approveEntry":
    case "withdrawEntry":
      actor = str(args[1]);
      detail = { id: str(args[0]) };
      break;
    case "setRequired":
      detail = { id: str(args[0]), required: args[1] === true };
      break;
    case "updateFeedback":
      detail = { id: str(args[0]) };
      break;
    case "storeSignatures":
      detail = { ids: strList(Array.isArray(args[0]) ? (args[0] as Array<{ id?: unknown }>).map((i) => i?.id) : null, 50) };
      break;
    default:
      break;
  }
  return { target_hub, actor, detail };
}

export function operatorAuthorized(authorization: string | undefined, token = env.CIVIC_OPERATOR_TOKEN): boolean {
  if (!token) return false;
  const header = authorization ?? "";
  if (!header.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice(7).trim());
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}

function isMethod(name: string): name is OperatorMethod {
  return (OPERATOR_METHODS as readonly string[]).includes(name);
}

export interface OperatorRouterOptions {
  /** Where each call's row goes (tests pass their own). */
  record?: (row: OperatorCallRow) => Promise<void>;
}

export function operatorRouter(api: () => OperatorApi, opts: OperatorRouterOptions = {}): Router {
  const record = opts.record ?? recordOperatorCall;
  const r = express.Router();
  r.use("/operator", (req, res, next) => {
    if (!env.CIVIC_OPERATOR_TOKEN) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    if (tokenTooShort()) {
      console.error(`[operator] CIVIC_OPERATOR_TOKEN is under ${MIN_TOKEN_LENGTH} characters: the operator API is off until it is replaced with a longer one.`);
      res.status(503).json({ error: `The hub's operator token is too short (under ${MIN_TOKEN_LENGTH} characters). Set a longer one on the hub and the console.`, code: "operator_token_too_short" });
      return;
    }
    if (!operatorAuthorized(req.headers.authorization)) {
      console.warn(`[operator] refused a call without the operator token (${req.method} ${req.path}, from ${clientIp(req)})`);
      res.status(401).json({ error: "Not the console.", code: "unauthorized" });
      return;
    }
    next();
  });
  r.post("/operator/rpc/:method", express.json({ limit: BODY_LIMIT }), async (req: Request, res: Response) => {
    const started = Date.now();
    const name = String(req.params.method);
    const ip = clientIp(req).slice(0, 100);
    const log = (outcome: OperatorCallRow["outcome"], status: number, described: Pick<OperatorCallRow, "target_hub" | "actor" | "detail">) =>
      record({ method: name.slice(0, 80), ...described, outcome, status, ip, duration_ms: Math.max(0, Date.now() - started) });
    if (!isMethod(name)) {
      await log("not_found", 404, { target_hub: null, actor: null, detail: null });
      res.status(404).json({ error: `No operator method "${name}".`, code: "not_found" });
      return;
    }
    const args = (req.body as { args?: unknown } | undefined)?.args ?? [];
    if (!Array.isArray(args)) {
      await log("refused", 400, { target_hub: null, actor: null, detail: null });
      res.status(400).json({ error: "Send { \"args\": [...] }.", code: "invalid_request" });
      return;
    }
    const impl = api();
    const fn = impl[name] as (...a: unknown[]) => Promise<unknown>;
    // Recorded before the answer goes: a serverless function may stop once it has answered.
    await fn
      .apply(impl, args)
      .then(async (result) => {
        await log("ok", 200, describeCall(name, args, result));
        res.setHeader("Cache-Control", "no-store");
        res.json({ result: result === undefined ? null : result });
      })
      .catch(async (err: unknown) => {
        if (err instanceof CivicError && err.status < 500) {
          await log("refused", err.status, describeCall(name, args));
          res.status(err.status).json({ error: err.message, code: err.code });
          return;
        }
        await log("failed", err instanceof CivicError ? err.status : 500, describeCall(name, args));
        const ref = newRef();
        const status = err instanceof CivicError ? err.status : 500;
        logUnexpected(req, err, status, ref, !(err instanceof CivicError));
        await flushErrors();
        res.status(status).json({
          error: err instanceof CivicError ? err.message : "The hub could not do that.",
          code: err instanceof CivicError ? err.code : "internal_error",
          ref,
        });
      });
  });
  r.use("/operator", (_req, res) => {
    res.status(404).json({ error: "not_found" });
  });
  return r;
}
