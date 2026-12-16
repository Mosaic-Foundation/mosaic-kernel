import { describe, it, expect } from "vitest";
import { paced } from "../../packages/civic.meeting_summary/pacing.js";

function fakeClock() {
  let t = 1_000;
  const slept: number[] = [];
  return {
    slept,
    clock: {
      now: () => t,
      sleep: async (ms: number) => {
        slept.push(ms);
        t += ms;
      },
    },
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe("paced", () => {
  it("leaves the gap between back-to-back calls, and none before the first", async () => {
    const c = fakeClock();
    const starts: number[] = [];
    const call = paced(async (n: number) => {
      starts.push(c.clock.now());
      return n * 2;
    }, 1500, c.clock);
    expect(await Promise.all([call(1), call(2), call(3)])).toEqual([2, 4, 6]);
    expect(starts).toEqual([1000, 2500, 4000]);
  });
  it("does not wait when the gap has already passed", async () => {
    const c = fakeClock();
    const call = paced(async () => "ok", 1500, c.clock);
    await call();
    c.advance(2000);
    await call();
    expect(c.slept).toEqual([]);
  });
  it("keeps going after a call fails", async () => {
    const c = fakeClock();
    let n = 0;
    const call = paced(async () => {
      n += 1;
      if (n === 1) throw new Error("Supadata 429");
      return "ok";
    }, 1500, c.clock);
    await expect(call()).rejects.toThrow("429");
    expect(await call()).toBe("ok");
  });
});
