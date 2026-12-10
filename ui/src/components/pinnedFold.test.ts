import { describe, expect, it } from "vitest";
import { isFolded } from "../../../features/pinning/ui/fold";

describe("the feed's Pinned card, folded", () => {
  it("is open when never folded", () => {
    expect(isFolded(["a", "b"], null)).toBe(false);
  });
  it("stays folded over the same pins", () => {
    expect(isFolded(["a", "b"], ["a", "b"])).toBe(true);
  });
  it("stays folded when a pin is taken down", () => {
    expect(isFolded(["a"], ["a", "b"])).toBe(true);
  });
  it("opens when something new is pinned", () => {
    expect(isFolded(["a", "c"], ["a", "b"])).toBe(false);
  });
  it("is not folded with nothing pinned", () => {
    expect(isFolded([], ["a"])).toBe(false);
  });
});
