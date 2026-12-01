// The Pinned card's read (features/pinning/ui/api.ts) is read once per page
// and again when an item is archived, restored, removed or put back (Adam,
// 2026-12-01: an archived pinned vote stayed on the card until a reload).

import { describe, expect, it, vi } from "vitest";

const request = vi.fn();
vi.mock("../services/http", () => ({ request: (...a: unknown[]) => request(...a) }));

const { loadBoard, onBoardChanged } = await import("../../../features/pinning/ui/api");
const { adminArchiveProcess, ITEMS_CHANGED } = await import("../services/api");

describe("the Pinned card after an item changes", () => {
  it("reads the card once, and again after an archive, without a reload", async () => {
    request.mockImplementation(async (method: string, path: string) =>
      method === "GET" && path === "/pins" ? { items: [], urgent: null, can_pin: true } : { id: "p1", status: "archived", message: "ok" },
    );
    const reread = vi.fn(() => void loadBoard());
    const off = onBoardChanged(reread);
    await loadBoard();
    await loadBoard();
    const gets = () => request.mock.calls.filter(([m, p]) => m === "GET" && p === "/pins").length;
    expect(gets()).toBe(1);

    await adminArchiveProcess("p1", "stale");
    expect(reread).toHaveBeenCalledTimes(1);
    expect(gets()).toBe(2);

    window.dispatchEvent(new CustomEvent(ITEMS_CHANGED));
    expect(gets()).toBe(3);
    off();
  });
});
