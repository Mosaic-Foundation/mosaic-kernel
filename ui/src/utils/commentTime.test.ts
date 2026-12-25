import { describe, it, expect } from "vitest";
import { commentTime } from "./commentTime";

const now = new Date(2026, 11, 24, 20, 30); // Dec 24 2026, 8:30 PM local
const at = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo, d, h, mi).toISOString();

describe("commentTime", () => {
  it("is relative for the first hour", () => {
    expect(commentTime(at(2026, 11, 24, 20, 30), now)).toBe("just now");
    expect(commentTime(at(2026, 11, 24, 20, 18), now)).toBe("12m ago");
  });
  it("gives the time today and yesterday", () => {
    expect(commentTime(at(2026, 11, 24, 15, 42), now)).toBe("3:42 PM");
    expect(commentTime(at(2026, 11, 23, 15, 42), now)).toBe("Yesterday 3:42 PM");
  });
  it("gives the date after that", () => {
    expect(commentTime(at(2026, 11, 20, 9, 5), now)).toBe("Dec 20, 9:05 AM");
    expect(commentTime(at(2025, 11, 20, 9, 5), now)).toBe("Dec 20, 2025");
  });
});
