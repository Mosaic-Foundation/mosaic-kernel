// Automatic plugin updates (2026-12-03): a newer version that asks for nothing
// beyond the grant a hub recorded is taken by the close job, as
// system:auto-update; one that asks for more waits for the admin, and is what
// the Admin digest's "plugin updates to review" line counts. All of a
// plugin's packages move together. CIVIC_PLUGIN_AUTO_UPDATE=off stops it.
// Everything below the service is stubbed: no database.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginCapabilities } from "../../src/shared/pluginGrant.js";

const caps = (adapters: string[] = ["mail"], tables: string[] = []): PluginCapabilities =>
  ({
    activities: { emit: [], listen: [] },
    state: { read: ["own-process"], write: ["own-process"], tables },
    adapters,
    network: { egress: [] },
    identity: { claims: ["participant-ref"] },
    ui: { surfaces: ["process-page"] },
  }) as unknown as PluginCapabilities;

interface Fake {
  plugin: string;
  name: string;
  version: string;
  caps: PluginCapabilities;
}
let deployed: Fake[] = [];
let rows: Array<Record<string, unknown>> = [];
let mounted = true;
const changes: Array<{ plugin: string; change: string; packages: Array<{ package: string; version: string }>; actor: string }> = [];
const audits: Array<{ actor: string; action: string; after: Record<string, unknown> }> = [];
let failFor: string | null = null;

let hubInScope: string | null = "floyd";
let readFails = false;
let reads = 0;
vi.mock("../../src/config/hubContext.js", () => ({ currentHubId: () => hubInScope ?? "floyd", currentHubIdOrNull: () => hubInScope }));
vi.mock("../../src/plugins/loader.js", () => ({
  verifyPackages: async () => {},
  loadedPackages: () =>
    deployed.map((d) => ({
      plugin: d.plugin,
      type: `civic.${d.plugin}`,
      pkg: { name: d.name, version: d.version, displayName: d.plugin, manifest: { capabilities: d.caps, tables: [], eventWords: {} } },
    })),
  packageVerdicts: () => deployed.map((d) => ({ package: d.name, version: d.version, mounted, approvedAt: "2026-12-03T10:00:00.000Z" })),
}));
vi.mock("../../src/db/hubPlugins.js", () => ({
  readHubPlugins: async () => {
    reads += 1;
    if (readFails) throw new Error("db down");
    return rows;
  },
  applyPluginChange: async (_hub: string, input: (typeof changes)[number]) => {
    if (input.plugin === failFor) throw new Error("db down");
    changes.push(input);
    return input.packages.length;
  },
}));
vi.mock("../../src/services/hubSettings.js", () => ({
  isPluginEnabled: async () => true,
  isPluginEnabledSync: () => true,
  isPluginWindingDownSync: () => false,
  getSetting: async () => null,
}));
vi.mock("../../src/db/hubSettingsStore.js", () => ({ invalidateHubSettings: () => {} }));
vi.mock("../../src/services/hubAdminAudit.js", () => ({
  recordHubAdminAudit: async (e: (typeof audits)[number]) => void audits.push(e),
}));
vi.mock("../../src/utils/reportError.js", () => ({ reportError: () => {} }));
vi.mock("../../src/services/processService.js", () => ({ countLiveProcessesByPlugin: async () => ({}) }));

const { autoUpdatePlugins, autoUpdateOnSight, resetAutoUpdateOnSight, pendingPluginUpdates, AUTO_UPDATE_ACTOR } = await import(
  "../../src/services/pluginInstall.js"
);

function row(plugin: string, name: string, version: string, c: PluginCapabilities, removed = false) {
  return { plugin, package: name, version, capabilities: c, removed_at: removed ? "2026-11-01T00:00:00Z" : null };
}

beforeEach(() => {
  deployed = [];
  rows = [];
  mounted = true;
  changes.length = 0;
  audits.length = 0;
  failFor = null;
  hubInScope = "floyd";
  readFails = false;
  reads = 0;
  resetAutoUpdateOnSight();
  vi.unstubAllEnvs();
});
afterEach(() => vi.unstubAllEnvs());

describe("automatic plugin updates", () => {
  it("takes a newer version that asks for nothing new, recorded as system:auto-update and in the admin log", async () => {
    deployed = [{ plugin: "vote", name: "@x/vote", version: "0.2.0", caps: caps() }];
    rows = [row("vote", "@x/vote", "0.1.0", caps())];
    expect(await autoUpdatePlugins()).toEqual([{ plugin: "vote", versions: ["@x/vote@0.2.0"] }]);
    expect(changes).toEqual([
      expect.objectContaining({ plugin: "vote", change: "upgrade", actor: AUTO_UPDATE_ACTOR, packages: [expect.objectContaining({ package: "@x/vote", version: "0.2.0" })] }),
    ]);
    expect(audits[0]).toMatchObject({ actor: AUTO_UPDATE_ACTOR, action: "plugin.update", after: { version: "0.2.0", adds: [] } });
    expect(await pendingPluginUpdates()).toEqual([]);
  });

  it("takes one that asks for less", async () => {
    deployed = [{ plugin: "brief", name: "@x/brief", version: "0.3.0", caps: caps([]) }];
    rows = [row("brief", "@x/brief", "0.2.0", caps(["mail", "ai"]))];
    expect(await autoUpdatePlugins()).toHaveLength(1);
  });

  it("leaves one that asks for more to the admin, and the digest counts it", async () => {
    deployed = [{ plugin: "brief", name: "@x/brief", version: "0.2.0", caps: caps(["mail", "ai"]) }];
    rows = [row("brief", "@x/brief", "0.1.0", caps(["mail"]))];
    expect(await autoUpdatePlugins()).toEqual([]);
    expect(changes).toEqual([]);
    expect(await pendingPluginUpdates()).toEqual([
      { plugin: "brief", name: "brief", version: "0.2.0", approved_at: "2026-12-03T10:00:00.000Z", asks_more: true },
    ]);
  });

  it("a new table is asking for more", async () => {
    deployed = [{ plugin: "vote", name: "@x/vote", version: "0.2.0", caps: caps(["mail"], ["vote_extra"]) }];
    rows = [row("vote", "@x/vote", "0.1.0", caps(["mail"]))];
    expect(await autoUpdatePlugins()).toEqual([]);
  });

  it("moves all of a plugin's packages together, or none when one asks for more", async () => {
    deployed = [
      { plugin: "vote", name: "@x/vote", version: "0.2.0", caps: caps() },
      { plugin: "vote", name: "@x/vote-results", version: "0.2.0", caps: caps(["mail", "ai"]) },
    ];
    rows = [row("vote", "@x/vote", "0.1.0", caps()), row("vote", "@x/vote-results", "0.1.0", caps())];
    expect(await autoUpdatePlugins()).toEqual([]);
    expect(changes).toEqual([]);

    deployed[1]!.caps = caps();
    expect(await autoUpdatePlugins()).toEqual([{ plugin: "vote", versions: ["@x/vote@0.2.0", "@x/vote-results@0.2.0"] }]);
  });

  it("does nothing for a plugin that is up to date, ahead, removed, or not mounted here", async () => {
    deployed = [
      { plugin: "a", name: "@x/a", version: "0.1.0", caps: caps() },
      { plugin: "b", name: "@x/b", version: "0.1.0", caps: caps() },
      { plugin: "c", name: "@x/c", version: "0.2.0", caps: caps() },
    ];
    rows = [row("a", "@x/a", "0.1.0", caps()), row("b", "@x/b", "0.2.0", caps()), row("c", "@x/c", "0.1.0", caps(), true)];
    expect(await autoUpdatePlugins()).toEqual([]);
    rows = [row("c", "@x/c", "0.1.0", caps())];
    mounted = false;
    expect(await autoUpdatePlugins()).toEqual([]);
    expect(changes).toEqual([]);
  });

  it("one plugin's failure does not stop the others", async () => {
    deployed = [
      { plugin: "a", name: "@x/a", version: "0.2.0", caps: caps() },
      { plugin: "b", name: "@x/b", version: "0.2.0", caps: caps() },
    ];
    rows = [row("a", "@x/a", "0.1.0", caps()), row("b", "@x/b", "0.1.0", caps())];
    failFor = "a";
    expect(await autoUpdatePlugins()).toEqual([{ plugin: "b", versions: ["@x/b@0.2.0"] }]);
  });

  it("CIVIC_PLUGIN_AUTO_UPDATE=off leaves every update to the admin, and the digest counts each", async () => {
    vi.stubEnv("CIVIC_PLUGIN_AUTO_UPDATE", "off");
    deployed = [{ plugin: "vote", name: "@x/vote", version: "0.2.0", caps: caps() }];
    rows = [row("vote", "@x/vote", "0.1.0", caps())];
    expect(await autoUpdatePlugins()).toEqual([]);
    expect(changes).toEqual([]);
    expect(await pendingPluginUpdates()).toEqual([expect.objectContaining({ plugin: "vote", asks_more: false })]);
  });
});

describe("on sight: a hub's first request after its server sees a new version (2026-12-11)", () => {
  it("takes the update once per hub for each set of mounted versions", async () => {
    deployed = [{ plugin: "vote", name: "@x/vote", version: "0.2.0", caps: caps() }];
    rows = [row("vote", "@x/vote", "0.1.0", caps())];
    await autoUpdateOnSight();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ actor: AUTO_UPDATE_ACTOR });
    await autoUpdateOnSight();
    expect(reads).toBe(1);

    // Another hub on the same server is checked for itself.
    hubInScope = "athens";
    await autoUpdateOnSight();
    expect(reads).toBe(2);

    // A newly approved version is a new set: checked again.
    hubInScope = "floyd";
    rows = [row("vote", "@x/vote", "0.2.0", caps())];
    deployed[0]!.version = "0.3.0";
    await autoUpdateOnSight();
    expect(reads).toBe(3);
    expect(changes.at(-1)!.packages[0]).toMatchObject({ version: "0.3.0" });
  });

  it("concurrent requests share one check", async () => {
    deployed = [{ plugin: "vote", name: "@x/vote", version: "0.2.0", caps: caps() }];
    rows = [row("vote", "@x/vote", "0.1.0", caps())];
    await Promise.all([autoUpdateOnSight(), autoUpdateOnSight(), autoUpdateOnSight()]);
    expect(reads).toBe(1);
    expect(changes).toHaveLength(1);
  });

  it("leaves one that asks for more to the admin", async () => {
    deployed = [{ plugin: "brief", name: "@x/brief", version: "0.2.0", caps: caps(["mail", "ai"]) }];
    rows = [row("brief", "@x/brief", "0.1.0", caps(["mail"]))];
    await autoUpdateOnSight();
    expect(changes).toEqual([]);
  });

  it("does nothing without a hub in scope, with nothing mounted, or with automatic updates off", async () => {
    deployed = [{ plugin: "vote", name: "@x/vote", version: "0.2.0", caps: caps() }];
    rows = [row("vote", "@x/vote", "0.1.0", caps())];
    hubInScope = null;
    await autoUpdateOnSight();
    hubInScope = "floyd";
    mounted = false;
    await autoUpdateOnSight();
    mounted = true;
    vi.stubEnv("CIVIC_PLUGIN_AUTO_UPDATE", "off");
    await autoUpdateOnSight();
    expect(reads).toBe(0);
    expect(changes).toEqual([]);
  });

  it("never throws, and tries a failed check again after five minutes", async () => {
    deployed = [{ plugin: "vote", name: "@x/vote", version: "0.2.0", caps: caps() }];
    rows = [row("vote", "@x/vote", "0.1.0", caps())];
    readFails = true;
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    try {
      await expect(autoUpdateOnSight()).resolves.toBeUndefined();
      readFails = false;
      await autoUpdateOnSight();
      expect(reads).toBe(1);
      now.mockReturnValue(1_000_000 + 5 * 60_000 + 1);
      await autoUpdateOnSight();
      expect(reads).toBe(2);
      expect(changes).toHaveLength(1);
    } finally {
      now.mockRestore();
    }
  });
});
