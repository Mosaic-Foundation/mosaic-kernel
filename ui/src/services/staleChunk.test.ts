// Reload once for page code a release replaced, but never while the tab is
// already leaving: Safari reports the downloads a navigation cancels as the
// same failed import, and a reload then yanked the tab back (Dec 15 2026).

import { afterEach, describe, expect, it, vi } from "vitest";

const reload = vi.fn();

async function load() {
  vi.resetModules();
  sessionStorage.clear();
  Object.defineProperty(window, "location", { value: { ...window.location, reload }, configurable: true });
  const mod = await import("./staleChunk");
  mod.installStaleChunkReload();
  return mod;
}

afterEach(() => {
  reload.mockReset();
});

describe("reloadForNewBuild", () => {
  it("reloads once, then not again within 30 seconds", async () => {
    const { reloadForNewBuild } = await load();
    expect(reloadForNewBuild(1_000_000)).toBe(true);
    expect(reloadForNewBuild(1_010_000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload a tab that is leaving, and does again once it is shown", async () => {
    const { reloadForNewBuild } = await load();
    window.dispatchEvent(new Event("pagehide"));
    expect(reloadForNewBuild(2_000_000)).toBe(false);
    window.dispatchEvent(new Event("pageshow"));
    expect(reloadForNewBuild(2_000_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload after beforeunload, unless the page stayed", async () => {
    vi.useFakeTimers();
    try {
      const { reloadForNewBuild } = await load();
      window.dispatchEvent(new Event("beforeunload"));
      expect(reloadForNewBuild(3_000_000)).toBe(false);
      expect(reload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(3000);
      expect(reloadForNewBuild(3_000_000)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a failed background preload does not reload", async () => {
    await load();
    const event = new Event("vite:preloadError", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
