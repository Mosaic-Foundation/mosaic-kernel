// The `ai` adapter (ADR-012): every model call the hub makes goes through
// aiComplete / aiConverse here, never to a provider directly.
//
// Two halves. The PROVIDER is the hosting layer's (src/hosting/anthropic.ts,
// or the fake in src/adapters/fakes/ai.ts): it talks to one vendor, retries a
// transient failure once, and classifies its failures. The GATE is this file,
// the engine's, and every caller gets it:
//   - a scheduled job's call (JOB_PURPOSES) is refused once the hub's jobs
//     have used `job_daily_tokens` in the last 24 hours (AiLimits, the
//     console's per-hub override), and an `ai.job_budget` report goes to the
//     errors adapter, once per hub per day per server. Residents are not
//     affected: their budget counts only the assistant's purposes.
//   - every call that answers is recorded in `ai_usage` with its purpose.
//   - a refusal because the provider account's usage limit or credit is used
//     up is reported as `ai.usage_limit` (the Oct 24 incident).
// A resident's call is admitted once per request, before any call, with
// admitAiCall() (src/services/aiBudget.ts): one request may make two calls
// (the assistant's follow-up nudge) and must count once.

import { CivicError, UnavailableError } from "../errors/index.js";
import { currentHubIdOrNull } from "../config/hubContext.js";
import { reportError } from "../utils/reportError.js";
import { JOB_PURPOSES, jobTokensToday, recordAiUsage, currentAiLimits, type AiPurpose } from "../services/aiBudget.js";
import { adapters } from "./index.js";
import { forHub, type HubQueryBuilder } from "../db/forHub.js";
import { createHash } from "node:crypto";

// --- What a caller asks ------------------------------------------------------

export interface AiSingleTurnInput {
  model: string;
  system?: string;
  userText: string;
  /** Base64-encoded document for PDF input. */
  documentBase64?: { data: string; mediaType: string; filename?: string };
  /** Upper bound on generated tokens. */
  maxTokens?: number;
  /**
   * How hard the model works, where it supports the setting: lower thinks
   * less and costs less. Left out, the model's own default.
   */
  effort?: "low" | "medium" | "high";
}

export interface AiMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiConversationInput {
  model: string;
  system?: string;
  messages: AiMessage[];
  maxTokens?: number;
  tools?: unknown[];
  /** e.g. {type:"any"} (must call some tool) or {type:"tool", name:"respond"}. */
  toolChoice?: unknown;
  /** Name of the client-defined tool whose call IS the reply; its input is returned as `structured`. */
  responseTool?: string;
}

export interface AiResult {
  text: string;
  model: string;
  usage?: { input_tokens?: number; output_tokens?: number };
  /** Server-side tool calls (web search) during the turn. */
  serverToolUses?: number;
  /** The `responseTool` call's input, when the caller named one. */
  structured?: unknown;
}

/** What a call is for. Recorded on every call; decides which budget it counts against. */
export type { AiPurpose };

export { JOB_PURPOSES };

/** Call metadata the provider may read (the fake answers by purpose). */
export interface AiCallContext {
  purpose: AiPurpose;
}

// --- The provider (hosting) ---------------------------------------------------

export interface AiProvider {
  /** "anthropic", "fake", "none". */
  readonly name: string;
  /** Has what it needs to make a call (a key). */
  configured(): boolean;
  /** The model a caller uses unless it has a reason not to. */
  defaultModel(): string;
  complete(input: AiSingleTurnInput, ctx: AiCallContext): Promise<AiResult>;
  converse(input: AiConversationInput, ctx: AiCallContext): Promise<AiResult>;
  /**
   * The provider's batch service, where it has one: half the price, answered
   * within hours (at most a day) rather than at once. A provider without it
   * leaves both out, and aiBatched() asks at once instead.
   */
  submitBatch?(requests: AiBatchRequest[]): Promise<{ batchId: string }>;
  /** Null while the batch is still working; every request's outcome once it has ended. */
  batchResults?(batchId: string): Promise<AiBatchOutcome[] | null>;
}

/** One request in a batch: `customId` names it in the answers (letters, digits, - and _, at most 64). */
export interface AiBatchRequest {
  customId: string;
  input: AiSingleTurnInput;
}

/** What came back for one request of an ended batch. */
export type AiBatchOutcome =
  | { customId: string; ok: true; result: AiResult }
  | { customId: string; ok: false; error: string };

/**
 * The provider's account refused the call because its usage limit or credit
 * is used up. A provider marks the error it throws with this flag; the gate
 * reports it.
 */
export interface UsageLimitMarked {
  aiUsageLimit?: true;
}

/** No provider is set up on this deployment: the person is told so in words. */
export function aiNotConfigured(): UnavailableError {
  return new UnavailableError(
    "The assistant isn't set up on this hub yet. Please contact the hub admin.",
    "ai_not_configured",
  );
}

/** The hub's scheduled jobs have used their day's tokens. */
export class AiJobBudgetError extends CivicError {
  constructor() {
    super(429, "ai_job_budget_spent", "This hub's scheduled AI work has reached its daily limit; it resumes within 24 hours.");
  }
}

// --- The gate -----------------------------------------------------------------

export function aiConfigured(): boolean {
  return adapters().ai.configured();
}

export function aiDefaultModel(): string {
  return adapters().ai.defaultModel();
}

export function isJobPurpose(purpose: AiPurpose): boolean {
  return JOB_PURPOSES.includes(purpose);
}

/** One `ai.job_budget` report per hub per rolling day per server. */
const reportedJobBudget = new Map<string, number>();
const DAY_MS = 24 * 60 * 60 * 1000;

async function admitJobCall(purpose: AiPurpose): Promise<void> {
  const hubId = currentHubIdOrNull();
  if (!hubId) return;
  const limit = currentAiLimits().job_daily_tokens;
  let spent: number;
  try {
    spent = await jobTokensToday(hubId);
  } catch (err) {
    // The ledger could not be read (the database is down, so the job's own
    // writes will fail too): let the call through rather than fail a job on
    // the ceiling's account. The next call reads it again.
    console.error(`[ai] the jobs' token total for ${hubId} could not be read: ${(err as Error).message}`);
    return;
  }
  if (spent < limit) return;
  const last = reportedJobBudget.get(hubId);
  if (last === undefined || Date.now() - last > DAY_MS) {
    reportedJobBudget.set(hubId, Date.now());
    reportError("ai.job_budget", "A hub's scheduled jobs reached their daily AI token ceiling; job calls pause until it rolls over.", {
      hub: hubId,
      purpose,
      spent,
      limit,
    });
  }
  throw new AiJobBudgetError();
}

function requireProvider(): AiProvider {
  const provider = adapters().ai;
  if (!provider.configured()) {
    console.error(`[ai] no AI provider is configured (${provider.name})`);
    throw aiNotConfigured();
  }
  return provider;
}

/** Report an account whose usage limit or credit is used up, then rethrow. */
function reportUsageLimit(err: unknown): never {
  const marked = (err as { cause?: UsageLimitMarked } & UsageLimitMarked) ?? {};
  if (marked.aiUsageLimit || marked.cause?.aiUsageLimit) {
    reportError("ai.usage_limit", "The AI provider refused a call: the account's usage limit or credit is used up.", {
      detail: String((marked.cause as Error | undefined)?.message ?? (err as Error).message).slice(0, 200),
    });
  }
  throw err;
}

async function gated(purpose: AiPurpose, model: string, call: () => Promise<AiResult>): Promise<AiResult> {
  requireProvider();
  if (isJobPurpose(purpose)) await admitJobCall(purpose);
  let result: AiResult;
  try {
    result = await call();
  } catch (err) {
    reportUsageLimit(err);
  }
  await recordAiUsage({ purpose, model, usage: result.usage, webSearches: result.serverToolUses ?? 0 });
  return result;
}

/** One question, one answer. */
export function aiComplete(purpose: AiPurpose, input: AiSingleTurnInput): Promise<AiResult> {
  return gated(purpose, input.model, () => adapters().ai.complete(input, { purpose }));
}

/** A conversation turn, with tools. */
export function aiConverse(purpose: AiPurpose, input: AiConversationInput): Promise<AiResult> {
  return gated(purpose, input.model, () => adapters().ai.converse(input, { purpose }));
}

// --- Batched calls ------------------------------------------------------------
//
// A scheduled job that can wait asks through aiBatched() with a key of its own
// (one meeting, say). The first ask sends the request to the provider's batch
// service and answers "pending"; the job moves on and asks again on a later
// run. Once the batch has ended the answer is recorded in ai_usage (batch:
// true, at half price) and handed over, and the row is gone. Kept between runs
// in ai_batch_requests, hub-scoped, with whatever `context` the job wants back
// so it need not fetch its inputs again.

/** What aiBatched() answers. */
export type AiBatchedState =
  | { status: "pending"; context: unknown }
  | { status: "ready"; result: AiResult; context: unknown; batched: boolean };

/** A batch the provider could not answer (errored, expired, canceled): the row is cleared, so the next ask sends it again. */
export class AiBatchFailedError extends Error {
  constructor(detail: string) {
    super(`The AI batch request failed: ${detail}`);
    this.name = "AiBatchFailedError";
  }
}

/** A batch answers within 24 hours; a request older than this is forgotten. */
const STALE_BATCH_MS = 3 * 24 * 60 * 60 * 1000;

/** Least time between two looks at one pending batch, so frequent runs don't poll the provider each time. */
const BATCH_CHECK_GAP_MS = 2 * 60 * 1000;

function batchRows(): HubQueryBuilder {
  const hubId = currentHubIdOrNull();
  if (!hubId) throw new Error("aiBatched needs a hub in scope");
  return forHub(hubId).from("ai_batch_requests");
}

/** A custom id the batch service accepts: letters, digits, - and _, at most 64. */
function batchCustomId(purpose: string, key: string): string {
  return `${purpose.replace(/[^a-zA-Z0-9]+/g, "-")}-${createHash("sha256").update(key).digest("hex").slice(0, 40)}`;
}

/**
 * Look up a batched request without sending one: "pending", "ready" (and the
 * row is cleared) or null when nothing was sent for this key. A pending batch
 * is checked with the provider at most every couple of minutes.
 */
export async function aiBatchedPeek(purpose: AiPurpose, key: string): Promise<AiBatchedState | null> {
  const provider = requireProvider();
  // No batch service: nothing was ever sent this way.
  if (!provider.submitBatch || !provider.batchResults) return null;
  const row = await batchRows().select("*").eq("purpose", purpose).eq("request_key", key).maybeSingle();
  if (!row) return null;
  if (row.status === "pending") {
    const lastLook = row.checked_at ? Date.parse(row.checked_at) : 0;
    if (Date.now() - lastLook >= BATCH_CHECK_GAP_MS) {
      let outcomes: AiBatchOutcome[] | null;
      try {
        outcomes = await provider.batchResults(row.batch_id);
      } catch (err) {
        // The provider could not be reached: still pending, looked at again next time.
        console.warn(`[ai] batch ${row.batch_id} could not be checked: ${(err as Error).message}`);
        return { status: "pending", context: row.context };
      }
      const nowIso = new Date().toISOString();
      if (!outcomes) {
        await batchRows().update({ checked_at: nowIso }).eq("purpose", purpose).eq("request_key", key);
        return { status: "pending", context: row.context };
      }
      const mine = outcomes.find((o) => o.customId === row.custom_id);
      if (mine && mine.ok) {
        await recordAiUsage({ purpose, model: row.model, usage: mine.result.usage, webSearches: 0, batch: true });
        row.status = "done";
        row.result = mine.result;
      } else {
        row.status = "failed";
        row.error = mine && !mine.ok ? mine.error : "no answer for this request in the ended batch";
      }
      await batchRows()
        .update({ status: row.status, result: row.result ?? null, error: row.error ?? null, checked_at: nowIso, finished_at: nowIso })
        .eq("purpose", purpose)
        .eq("request_key", key);
    }
  }
  if (row.status === "pending") return { status: "pending", context: row.context };
  // Answered or failed: handed over once, then gone.
  await batchRows().delete().eq("purpose", purpose).eq("request_key", key);
  if (row.status === "failed") throw new AiBatchFailedError(String(row.error ?? "unknown"));
  return { status: "ready", result: row.result as AiResult, context: row.context, batched: true };
}

/**
 * A job's request through the batch service: the answer if an earlier run's
 * batch has one, "pending" while it works, and a new batch sent when there is
 * none. `context` is kept with the request and handed back with it. When the
 * provider has no batch service, asks at once and answers "ready".
 */
export async function aiBatched(
  purpose: AiPurpose,
  key: string,
  input: AiSingleTurnInput,
  context: unknown = {},
): Promise<AiBatchedState> {
  const provider = requireProvider();
  if (!provider.submitBatch || !provider.batchResults) {
    const result = await aiComplete(purpose, input);
    return { status: "ready", result, context, batched: false };
  }
  const earlier = await aiBatchedPeek(purpose, key);
  if (earlier) return earlier;
  if (isJobPurpose(purpose)) await admitJobCall(purpose);
  // Requests nobody came back for (the meeting was summarized another way, or
  // deleted) are let go after a few days.
  await batchRows()
    .delete()
    .eq("purpose", purpose)
    .lt("submitted_at", new Date(Date.now() - STALE_BATCH_MS).toISOString())
    .then(undefined, (err: Error) => console.warn(`[ai] old batch requests not cleared: ${err.message}`));
  const customId = batchCustomId(purpose, key);
  let batchId: string;
  try {
    ({ batchId } = await provider.submitBatch([{ customId, input }]));
  } catch (err) {
    reportUsageLimit(err);
  }
  await batchRows().insert({
    purpose,
    request_key: key,
    custom_id: customId,
    batch_id: batchId,
    model: input.model,
    status: "pending",
    context: context ?? {},
  });
  console.log(`[ai] ${purpose} sent to the batch service: batch=${batchId} key=${key}`);
  return { status: "pending", context };
}

/** Forget a batched request (an immediate run answered it instead). The batch itself is left to finish; its answer is not used. */
export async function aiBatchedForget(purpose: AiPurpose, key: string): Promise<void> {
  const provider = adapters().ai;
  if (!provider.submitBatch || !provider.batchResults) return;
  await batchRows().delete().eq("purpose", purpose).eq("request_key", key);
}

/** Tests only: forget which hubs were reported. */
export function resetAiGateForTests(): void {
  reportedJobBudget.clear();
}
