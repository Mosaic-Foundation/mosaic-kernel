// A process closes at 11:59:59 PM on its last day, in the hub's zone (Adam, 2026-12-02).
import { describe, expect, it } from "vitest";
import { endOfDayIn } from "../../src/utils/hubTime.js";

describe("the end of a day in the hub's zone", () => {
  it("is 11:59:59 PM local on the day the moment falls on", () => {
    // 2:41 PM on Jan 9 in New York (EST, UTC-5).
    expect(endOfDayIn(Date.parse("2027-01-09T19:41:00Z"), "America/New_York").toISOString()).toBe("2027-01-10T04:59:59.000Z");
    // 9 PM Jan 9 in Los Angeles is already Jan 10 in UTC, but still Jan 9 there.
    expect(endOfDayIn(Date.parse("2027-01-10T05:00:00Z"), "America/Los_Angeles").toISOString()).toBe("2027-01-10T07:59:59.000Z");
    expect(endOfDayIn(Date.parse("2027-01-09T19:41:00Z"), "UTC").toISOString()).toBe("2027-01-09T23:59:59.000Z");
  });

  it("uses the offset of that day across a daylight-saving change", () => {
    // Started in winter, ends Mar 14 2027, after clocks go forward (EDT, UTC-4).
    expect(endOfDayIn(Date.parse("2027-03-14T15:00:00Z"), "America/New_York").toISOString()).toBe("2027-03-15T03:59:59.000Z");
    // The day clocks go back (Nov 7 2027): the day ends in EST.
    expect(endOfDayIn(Date.parse("2027-11-07T05:30:00Z"), "America/New_York").toISOString()).toBe("2027-11-08T04:59:59.000Z");
  });

  it("falls back to UTC for a zone the runtime does not know", () => {
    expect(endOfDayIn(Date.parse("2027-01-09T19:41:00Z"), "Not/AZone").toISOString()).toBe("2027-01-09T23:59:59.000Z");
  });

  it("is a whole second whatever the moment's milliseconds", () => {
    expect(endOfDayIn(Date.parse("2027-01-09T19:41:00.476Z"), "America/New_York").toISOString()).toBe("2027-01-10T04:59:59.000Z");
    expect(endOfDayIn(Date.parse("2027-01-09T19:41:00.999Z"), "UTC").toISOString()).toBe("2027-01-09T23:59:59.000Z");
  });

  it("leaves 11:59:59 PM itself where it is", () => {
    expect(endOfDayIn(Date.parse("2027-01-10T04:59:59Z"), "America/New_York").toISOString()).toBe("2027-01-10T04:59:59.000Z");
  });
});
