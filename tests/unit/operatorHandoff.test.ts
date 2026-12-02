// The start page's signed-in link (src/operator/inHub.ts handoffRefusal;
// security audit 2026-11-14, H1 fix 2): only for one of the hub's admins, and
// only in the first minutes after the hub is made. Without this, the operator
// token could sign in as anyone on any hub.

import { describe, expect, it } from "vitest";
import { HANDOFF_WINDOW_MS, handoffRefusal } from "../../src/operator/inHub.js";

const NOW = Date.parse("2026-12-02T16:00:00Z");
const fresh = { created_at: new Date(NOW - 60_000).toISOString() };

describe("the handoff link", () => {
  it("is made for an admin of a hub made minutes ago", () => {
    expect(handoffRefusal(fresh, ["creator@example.test"], "creator@example.test", NOW)).toBeNull();
    expect(handoffRefusal(fresh, ["Creator@Example.test"], " creator@example.TEST ", NOW)).toBeNull();
  });

  it("is refused for anyone not on the hub's admin list", () => {
    expect(handoffRefusal(fresh, ["creator@example.test"], "someone@example.test", NOW)).toMatch(/admins/);
    expect(handoffRefusal(fresh, [], "creator@example.test", NOW)).toMatch(/admins/);
    expect(handoffRefusal(fresh, ["creator@example.test"], "", NOW)).toMatch(/admins/);
  });

  it("is refused once the hub is older than the window", () => {
    const old = { created_at: new Date(NOW - HANDOFF_WINDOW_MS - 1000).toISOString() };
    expect(handoffRefusal(old, ["creator@example.test"], "creator@example.test", NOW)).toMatch(/first minutes/);
    expect(handoffRefusal({ created_at: "2026-01-01T00:00:00Z" }, ["creator@example.test"], "creator@example.test", NOW)).toMatch(/first minutes/);
    expect(handoffRefusal({ created_at: "not a date" }, ["creator@example.test"], "creator@example.test", NOW)).toMatch(/first minutes/);
  });
});
