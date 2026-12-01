// The end-date line under every process page's header (2026-12-01): what
// the server says about when a process ends.
import { describe, expect, it } from "vitest";
import { endsOf } from "../../src/services/processEnds.js";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const LATER = "2027-01-09T19:41:00.000Z";
const EARLIER = "2026-11-20T17:00:00.000Z";
const early = { at: "2026-11-25T15:00:00.000Z", original_deadline: LATER, note: "Enough input." };

describe("when a process ends", () => {
  it("says when an open process ends", () => {
    for (const status of ["active", "proposed", "threshold_met"] as const) {
      expect(endsOf(status, LATER, undefined, NOW)).toEqual({ state: "open", at: LATER });
    }
  });

  it("says when a process closed at its deadline ended", () => {
    expect(endsOf("closed", EARLIER, undefined, NOW)).toEqual({ state: "ended", at: EARLIER });
    expect(endsOf("finalized", EARLIER, undefined, NOW)).toEqual({ state: "ended", at: EARLIER });
  });

  it("names the close, not the old deadline, when an admin closed it early", () => {
    expect(endsOf("closed", LATER, early, NOW)).toEqual({ state: "closed_early", at: early.at });
  });

  it("names no date for a process that ended before its deadline without a close-early record", () => {
    expect(endsOf("closed", LATER, undefined, NOW)).toEqual({ state: null, at: null });
  });

  it("has no line without a deadline, before it starts, or under review", () => {
    expect(endsOf("active", null, undefined, NOW)).toEqual({ state: null, at: null });
    expect(endsOf("draft", LATER, undefined, NOW)).toEqual({ state: null, at: null });
    expect(endsOf("pending_review", LATER, undefined, NOW)).toEqual({ state: null, at: null });
  });
});
