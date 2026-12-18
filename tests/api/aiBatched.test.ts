// AI batch requests (2026-12-18): a scheduled job's request goes to the
// provider's batch service at half price and is picked up on a later run.
// In-process on Athens, with a provider that has a batch service kept in
// memory, as archiveNotice.test.ts runs in-process. No paid call is made.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localRest, localStack } from "../fixtures/adminSession.js";
import type { AiBatchOutcome, AiBatchRequest, AiProvider } from "../../src/adapters/ai.js";

const LOCAL_JWT_SECRET = "super-secret-jwt-token-with-at-least-32-characters-long";
const LOCAL_PUBLISHABLE_KEY = "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const run = Date.now().toString(36);
const KEY = `test-batch-${run}`;

async function inProcess() {
  const { url, key } = localStack();
  process.env.SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = key;
  if (process.env.CIVIC_EXPECT_HUB_DB_MODE?.trim() === "hub_token") {
    process.env.CIVIC_HUB_MINTED_TOKEN = "true";
    process.env.CIVIC_HUB_SIGNING_KEY ??= LOCAL_JWT_SECRET;
    process.env.SUPABASE_PUBLISHABLE_KEY ??= LOCAL_PUBLISHABLE_KEY;
  } else {
    process.env.CIVIC_HUB_MINTED_TOKEN = "false";
  }
  const { getHubBySlug } = await import("../../src/db/hubs.js");
  const { fetchHubSettings } = await import("../../src/db/hubSettingsStore.js");
  const { runWithHub } = await import("../../src/config/hubContext.js");
  const hub = (await getHubBySlug("athens"))!;
  const settings = await fetchHubSettings("athens");
  return <T>(fn: () => Promise<T>) => runWithHub(hub, settings, fn);
}

/** A provider whose batch service is a map: `finish` ends every batch with an answer. */
function batchProvider() {
  const sent: AiBatchRequest[][] = [];
  const ended = new Map<string, AiBatchOutcome[]>();
  let immediate = 0;
  const provider: AiProvider = {
    name: "batch-test",
    configured: () => true,
    defaultModel: () => "test-model",
    async complete(input) {
      immediate += 1;
      return { text: "at once", model: input.model, usage: { input_tokens: 1, output_tokens: 1 } };
    },
    async converse() {
      throw new Error("not used");
    },
    async submitBatch(requests) {
      sent.push(requests);
      return { batchId: `batch_${sent.length}` };
    },
    async batchResults(batchId) {
      return ended.get(batchId) ?? null;
    },
  };
  return {
    provider,
    sent,
    immediateCalls: () => immediate,
    finish(ok: boolean) {
      sent.forEach((reqs, i) =>
        ended.set(
          `batch_${i + 1}`,
          reqs.map((r) =>
            ok
              ? { customId: r.customId, ok: true as const, result: { text: "from the batch", model: "test-model", usage: { input_tokens: 1000, output_tokens: 200 } } }
              : { customId: r.customId, ok: false as const, error: "expired" },
          ),
        ),
      );
    },
  };
}

let inAthens: Awaited<ReturnType<typeof inProcess>>;

beforeAll(async () => {
  inAthens = await inProcess();
});

afterAll(async () => {
  await localRest(`ai_batch_requests?hub_id=eq.athens&request_key=like.test-batch-*`, { method: "DELETE" });
  await localRest(`ai_usage?hub_id=eq.athens&model=eq.test-model`, { method: "DELETE" });
  const { installAdapters } = await import("../../src/adapters/index.js");
  const { fakeAi } = await import("../../src/adapters/fakes/ai.js");
  installAdapters({ ai: fakeAi() });
});

describe("a job's request through the batch service", () => {
  it("is sent once, pending until the batch ends, then handed over once and recorded as batch usage", async () => {
    const { installAdapters } = await import("../../src/adapters/index.js");
    const { aiBatched, aiBatchedPeek } = await import("../../src/adapters/ai.js");
    const b = batchProvider();
    installAdapters({ ai: b.provider });
    const input = { model: "test-model", userText: "Summarize." };

    const first = await inAthens(() => aiBatched("job.meeting_summary", KEY, input, { transcript: [1, 2] }));
    expect(first.status).toBe("pending");
    expect(b.sent).toHaveLength(1);

    // Asked again before it ends: nothing new is sent.
    const again = await inAthens(() => aiBatched("job.meeting_summary", KEY, input, {}));
    expect(again.status).toBe("pending");
    expect(b.sent).toHaveLength(1);

    b.finish(true);
    // The look at a pending batch is spaced; make the last look old.
    await localRest(`ai_batch_requests?hub_id=eq.athens&request_key=eq.${KEY}`, {
      method: "PATCH",
      body: JSON.stringify({ checked_at: new Date(Date.now() - 10 * 60_000).toISOString() }),
    });
    const ready = await inAthens(() => aiBatchedPeek("job.meeting_summary", KEY));
    expect(ready).toMatchObject({ status: "ready", result: { text: "from the batch" }, context: { transcript: [1, 2] } });
    expect(b.immediateCalls()).toBe(0);

    // Handed over once: the row is gone.
    expect(await inAthens(() => aiBatchedPeek("job.meeting_summary", KEY))).toBeNull();
    const usage = (await localRest(`ai_usage?hub_id=eq.athens&model=eq.test-model&select=batch,input_tokens,output_tokens`)) as Array<Record<string, unknown>>;
    expect(usage).toContainEqual({ batch: true, input_tokens: 1000, output_tokens: 200 });
  });

  it("a request the batch could not answer fails once, and the next ask sends it again", async () => {
    const { installAdapters } = await import("../../src/adapters/index.js");
    const { aiBatched, aiBatchedPeek, AiBatchFailedError } = await import("../../src/adapters/ai.js");
    const b = batchProvider();
    installAdapters({ ai: b.provider });
    const key = `${KEY}-fail`;
    await inAthens(() => aiBatched("job.meeting_summary", key, { model: "test-model", userText: "x" }));
    b.finish(false);
    await expect(inAthens(() => aiBatchedPeek("job.meeting_summary", key))).rejects.toBeInstanceOf(AiBatchFailedError);
    const resent = await inAthens(() => aiBatched("job.meeting_summary", key, { model: "test-model", userText: "x" }));
    expect(resent.status).toBe("pending");
    expect(b.sent).toHaveLength(2);
  });

  it("a provider without a batch service is asked at once", async () => {
    const { installAdapters } = await import("../../src/adapters/index.js");
    const { aiBatched } = await import("../../src/adapters/ai.js");
    const b = batchProvider();
    const { submitBatch: _s, batchResults: _r, ...plain } = b.provider;
    installAdapters({ ai: plain as AiProvider });
    const got = await inAthens(() => aiBatched("job.meeting_summary", `${KEY}-plain`, { model: "test-model", userText: "x" }));
    expect(got).toMatchObject({ status: "ready", batched: false, result: { text: "at once" } });
  });
});
