// The Admin digest's "plugin updates to review" line (2026-12-03): new is a
// waiting version Civic.Social approved inside the window, waiting is every
// plugin with one, and each is listed with a link to its card. A failed read
// leaves the line out, not the email.

import { beforeEach, describe, expect, it, vi } from "vitest";

let pending: Array<{ plugin: string; name: string; version: string; approved_at: string | null; asks_more: boolean }> = [];
let fail = false;
vi.mock("../../src/services/pluginInstall.js", () => ({
  pendingPluginUpdates: async () => {
    if (fail) throw new Error("db down");
    return pending;
  },
}));

const { pluginUpdatesLine } = await import("../../src/modules/civic.admin_waiting/service.js");
const SINCE = "2026-12-02T13:00:00.000Z";
const UNTIL = "2026-12-03T13:00:00.000Z";
const UI = "https://floyd.civic.social";

beforeEach(() => {
  pending = [];
  fail = false;
});

describe("the plugin updates line", () => {
  it("counts as new only a version approved in the window, and every one as waiting", async () => {
    pending = [
      { plugin: "brief", name: "Briefs", version: "0.3.0", approved_at: "2026-12-03T09:00:00.000Z", asks_more: true },
      { plugin: "meeting_summary", name: "Meeting summaries", version: "0.4.0", approved_at: "2026-11-20T09:00:00.000Z", asks_more: true },
    ];
    const line = await pluginUpdatesLine(SINCE, UNTIL, UI);
    expect(line).toMatchObject({ id: "plugin_updates", new_count: 1, waiting: 2, url: `${UI}/admin/settings/plugins` });
    expect(line!.details).toEqual([
      { text: expect.stringMatching(/^Briefs: version 0\.3\.0 would be able to do something new\./), url: `${UI}/admin/settings/plugins#brief` },
      { text: expect.stringMatching(/^Meeting summaries: version 0\.4\.0/), url: `${UI}/admin/settings/plugins#meeting-summary` },
    ]);
  });

  it("is a zero line, which the email leaves out, when nothing waits", async () => {
    expect(await pluginUpdatesLine(SINCE, UNTIL, UI)).toMatchObject({ new_count: 0, waiting: 0 });
    expect((await pluginUpdatesLine(SINCE, UNTIL, UI))!.details).toBeUndefined();
  });

  it("is left out when the updates cannot be read", async () => {
    fail = true;
    expect(await pluginUpdatesLine(SINCE, UNTIL, UI)).toBeNull();
  });
});
