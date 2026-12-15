// A plugin's drafting form reaches its own drafts by the path its manifest
// declares (Dec 15 2026): DraftPage was limited to four named kinds.

import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.fn();
vi.mock("./http", () => ({ request: (...args: unknown[]) => request(...args), upload: vi.fn() }));
vi.mock("./aboutYou", () => ({ askAboutYouFirst: () => Promise.resolve() }));

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue({});
});

describe("draftApi", () => {
  it("uses a plugin's own drafts path", async () => {
    const { draftApi } = await import("./api");
    const api = draftApi("/petitions/drafts/");
    await api.create({});
    await api.update("d1", { title: "x" });
    await api.submit("d1");
    expect(request.mock.calls.map((c) => `${c[0]} ${c[1]}`)).toEqual([
      "POST /petitions/drafts",
      "PATCH /petitions/drafts/d1",
      "POST /petitions/drafts/d1/submit",
    ]);
  });

  it("still knows the four short names", async () => {
    const { draftApi } = await import("./api");
    await draftApi("conversation").get("d2");
    expect(request).toHaveBeenCalledWith("GET", "/deliberations/drafts/d2");
  });
});
