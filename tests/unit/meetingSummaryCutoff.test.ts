import { describe, it, expect } from "vitest";
import { DEFAULT_CUTOFF_MONTHS, defaultCutoffDate } from "../../src/shared/meetingSummaryRules.js";

describe("defaultCutoffDate", () => {
  it("is three months back", () => {
    expect(DEFAULT_CUTOFF_MONTHS).toBe(3);
    expect(defaultCutoffDate("2026-12-16")).toBe("2026-09-16");
  });
  it("crosses a year", () => {
    expect(defaultCutoffDate("2027-02-10")).toBe("2026-11-10");
  });
  it("takes a short month's last day", () => {
    expect(defaultCutoffDate("2027-05-31")).toBe("2027-02-28");
    expect(defaultCutoffDate("2028-05-31")).toBe("2028-02-29");
  });
});
