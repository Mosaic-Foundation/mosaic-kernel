// The Anthropic provider's batch service (2026-12-18): meeting summaries go
// through Message Batches at half price. One POST sends the requests, a GET
// says whether the batch has ended, its results come as one JSON line each.

import { afterEach, describe, expect, it, vi } from "vitest";
import { anthropicProvider } from "../../src/hosting/anthropic";

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

describe("anthropicProvider — the batch service", () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.ANTHROPIC_API_KEY;
  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env.ANTHROPIC_API_KEY = originalKey;
  });

  it("sends each request as a Messages body under its custom id, with its effort", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    const seen: Array<{ url: string; body: Record<string, any> }> = [];
    globalThis.fetch = vi.fn(async (url: unknown, init?: RequestInit) => {
      seen.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return json({ id: "msgbatch_1", processing_status: "in_progress" });
    }) as typeof fetch;

    const sent = await anthropicProvider.submitBatch!([
      { customId: "job-meeting-summary-abc", input: { model: "claude-sonnet-5-5", userText: "Summarize.", maxTokens: 16000, effort: "low" } },
    ]);
    expect(sent).toEqual({ batchId: "msgbatch_1" });
    expect(seen[0].url).toBe("https://api.anthropic.com/v1/messages/batches");
    const req = seen[0].body.requests[0];
    expect(req.custom_id).toBe("job-meeting-summary-abc");
    expect(req.params).toMatchObject({
      model: "claude-sonnet-5-5",
      max_tokens: 16000,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: [{ type: "text", text: "Summarize." }] }],
    });
  });

  it("answers null while the batch works", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    globalThis.fetch = vi.fn(async () => json({ id: "msgbatch_1", processing_status: "in_progress", results_url: null })) as typeof fetch;
    expect(await anthropicProvider.batchResults!("msgbatch_1")).toBeNull();
  });

  it("reads every request's outcome once it has ended, thinking left out of the text", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    const lines = [
      {
        custom_id: "a",
        result: {
          type: "succeeded",
          message: {
            model: "claude-sonnet-5-5",
            content: [{ type: "thinking", thinking: "" }, { type: "text", text: "{\"blocks\":[]}" }],
            usage: { input_tokens: 50000, output_tokens: 3000 },
          },
        },
      },
      { custom_id: "b", result: { type: "errored", error: { type: "error", error: { type: "invalid_request_error", message: "too long" } } } },
      { custom_id: "c", result: { type: "expired" } },
    ];
    globalThis.fetch = vi.fn(async (url: unknown) =>
      String(url).endsWith("/results")
        ? new Response(lines.map((l) => JSON.stringify(l)).join("\n") + "\n", { status: 200 })
        : json({ id: "msgbatch_1", processing_status: "ended", results_url: "https://api.anthropic.com/v1/messages/batches/msgbatch_1/results" }),
    ) as typeof fetch;

    const out = await anthropicProvider.batchResults!("msgbatch_1");
    expect(out).toEqual([
      { customId: "a", ok: true, result: { text: "{\"blocks\":[]}", model: "claude-sonnet-5-5", usage: { input_tokens: 50000, output_tokens: 3000 } } },
      { customId: "b", ok: false, error: "errored: invalid_request_error too long" },
      { customId: "c", ok: false, error: "expired" },
    ]);
  });

  it("does not send a batch twice when the send fails", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    const fetchMock = vi.fn(async () => new Response("upstream", { status: 502 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await expect(anthropicProvider.submitBatch!([{ customId: "x", input: { model: "m", userText: "t" } }])).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
