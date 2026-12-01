import { describe, expect, it } from "vitest";
import { endsLine } from "./processEnds";

const AT = "2027-01-09T19:41:00.000Z";

describe("the end-date line's words", () => {
  it("says when it ends, in the hub's zone", () => {
    expect(endsLine({ state: "open", at: AT }, "America/New_York")).toBe("Ends January 9, 2027");
    // The day is the hub's: late evening in New York is already the next day in UTC.
    expect(endsLine({ state: "open", at: "2027-01-10T04:59:00.000Z" }, "America/New_York")).toBe("Ends January 9, 2027");
    expect(endsLine({ state: "open", at: "2027-01-10T04:59:00.000Z" }, "UTC")).toBe("Ends January 10, 2027");
  });

  it("says when it ended once it closed at its deadline", () => {
    expect(endsLine({ state: "ended", at: AT }, "America/New_York")).toBe("Ended January 9, 2027");
  });

  it("leaves a close-early to the closed-early note, and draws nothing without a date", () => {
    expect(endsLine({ state: "closed_early", at: AT }, "America/New_York")).toBeNull();
    expect(endsLine({ state: null, at: null }, "America/New_York")).toBeNull();
    expect(endsLine(undefined, "America/New_York")).toBeNull();
  });

  it("falls back to the reader's zone for a zone the browser does not know", () => {
    expect(endsLine({ state: "open", at: AT }, "Not/AZone")).toMatch(/^Ends January (9|10), 2027$/);
  });
});
