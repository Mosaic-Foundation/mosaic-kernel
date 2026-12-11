// Installing and removing a plugin on a hub (plugin session 1, ADR-014): what
// the Plugins page's Install, Stop now and Wind down do.
//
// A plugin (the switch an admin sees: "Votes") is carried by one or more
// packages (Votes and Vote results). Its install record is hub_plugins, one
// row per package: the version and the grant the hub recorded, who installed
// or removed it and when. The runtime gate stays plugin.<id>.enabled; the
// record follows it (20261025000100), and apply_plugin_change() writes both
// together.
//
//   install     the catalog's approved grant for each package the deployment
//               mounts is recorded, and the plugin is switched on.
//   stop now    the plugin is switched off: what a switch-off always did. Its
//               processes are no longer served, nothing is deleted, and
//               installing again brings everything back.
//   wind down   nothing new of its kind can be started from now on
//               (assertProcessTypeCreatable); its open processes run to their
//               close and publish as normal; when the last one has closed, the
//               close job switches it off (finishWindDowns, from vote_close).
//               Offered for a plugin whose processes close at a deadline: one
//               whose items never close by themselves can only be stopped.
//
//   update      (plugin session 2, ADR-015) a deployment runs one version of
//               each package for every hub; the hub records the version whose
//               grant its admin approved. When the deployment runs a newer
//               version, the page offers Update with what changes in the grant,
//               in the same words; Update records the new version and grant.
//               Until then the hub's seams hold the package to the grant the
//               hub approved, and it does without what the new version adds.
//               A version Civic.Social marked required is recorded on every
//               hub by the loader, and the page says so.
//
//   auto update (2026-12-03, Adam) a newer version that asks for nothing
//               beyond the grant the hub already recorded is taken on the
//               hub's behalf by the close job (autoUpdatePlugins, from
//               vote_close, every 15 minutes), as system:auto-update, and the
//               page says so. Only a version that would be able to do
//               something new waits for an admin's Update. All of a plugin's
//               packages move together, or none: one package that asks for
//               more holds the whole plugin for the admin.
//               CIVIC_PLUGIN_AUTO_UPDATE=off turns it off on a deployment.
//               Since 2026-12-11 it also runs on a hub's first request after
//               its server sees a new set of approved versions
//               (autoUpdateOnSight, src/middleware/pluginAutoUpdate.ts), so an
//               approval reaches a hub within about a minute even where
//               scheduled jobs do not run (dev); the close job stays as the
//               fallback for a hub nobody visits.
//
// A hub only ever sees plugins whose packages are approved in the catalog and
// mounted on this deployment.

import { currentSpaceType, pluginRequired } from "../shared/spaceTypes.js";
import { ConflictError, NotFoundError, ValidationError } from "../errors/index.js";
import { currentHubId, currentHubIdOrNull } from "../config/hubContext.js";
import { applyPluginChange, readHubPlugins, type HubPluginRow, type PluginChange } from "../db/hubPlugins.js";
import { invalidateHubSettings } from "../db/hubSettingsStore.js";
import { isPluginEnabled, isPluginEnabledSync, isPluginWindingDownSync, getSetting } from "./hubSettings.js";
import { countLiveProcessesByPlugin } from "./processService.js";
import { getManifests, processTypeDisplays } from "../processes/registry.js";
import { loadedPackages, packageVerdicts, verifyPackages, type PackageVerdict } from "../plugins/loader.js";
import { beyondGrant, compareVersions, grantChangesInPlainWords, grantInPlainWords } from "../shared/pluginGrant.js";
import { orderAfterSwitchingOff } from "../shared/navSections.js";
import { KEYS } from "../models/hubSettings.js";
import { recordHubAdminAudit } from "./hubAdminAudit.js";
import { reportError } from "../utils/reportError.js";
import { env } from "../config/env.js";

/** Who an automatic update is recorded as (hub_plugins.upgraded_by, the admin log). */
export const AUTO_UPDATE_ACTOR = "system:auto-update";

export type InstallState = "installed" | "winding_down" | "removed" | "unavailable";

export interface PluginPackageView {
  package: string;
  /** The version whose grant the hub approved; for a plugin not installed, the version Install would record. */
  version: string;
  display_name: string;
  type: string;
  /** That version's grant, as the Install confirmation says it. */
  grant: { can: string[]; cannot: string[] };
  /** When Civic.Social checked and approved the version this deployment runs; null when it is not mounted here. */
  approved_at: string | null;
  checked_at: string | null;
  /** This deployment runs a newer version than the hub approved: what Update changes, in the same words. */
  update: { version: string; adds: string[]; drops: string[] } | null;
  /** The last update, when Civic.Social made it because the version is required. */
  required_update: { from: string; to: string; at: string } | null;
  /** The last update, when the hub took it by itself because it asked for nothing new. */
  auto_update: { from: string; to: string; at: string } | null;
}

export interface PluginInstallView {
  plugin: string;
  name: string;
  state: InstallState;
  packages: PluginPackageView[];
  /** Its open processes (the wind-down waits for these). */
  open: number;
  /**
   * Whether its processes close at a deadline. Wind down is offered either
   * way (design pass, decision 14): with deadlines it ends by itself when the
   * last open item closes; without, nothing new starts and what exists stays,
   * until the admin stops it.
   */
  wind_down_offered: boolean;
  installed_at: string | null;
  installed_by: string | null;
  removed_at: string | null;
  winding_down_since: string | null;
  /** Some package has an update the hub has not approved (installed plugins only). */
  update_available: boolean;
}

/** The process plugins packages provide, each with its packages, in the Plugins section's order. */
function pluginsWithPackages(): Array<{ plugin: string; name: string; packages: ReturnType<typeof loadedPackages>[number][] }> {
  const out = new Map<string, { plugin: string; name: string; order: number; packages: ReturnType<typeof loadedPackages>[number][] }>();
  for (const p of loadedPackages()) {
    const section = p.pkg.manifest.pluginSection;
    const entry = out.get(p.plugin) ?? { plugin: p.plugin, name: p.pkg.displayName, order: Number.MAX_SAFE_INTEGER, packages: [] };
    if (section) {
      entry.name = section.name;
      entry.order = section.order;
    }
    entry.packages.push(p);
    out.set(p.plugin, entry);
  }
  return [...out.values()].sort((a, b) => a.order - b.order);
}

function hasDeadlines(plugin: string): boolean {
  return getManifests().some((m) => m.descriptor.plugin === plugin && m.descriptor.deadline !== null);
}

/** A plugin's switch and wind-down flag, read fresh (not the request's snapshot): an install changes them mid-request. */
async function switchesNow(plugin: string): Promise<{ on: boolean; winding: boolean }> {
  const hubId = currentHubId();
  const [on, winding] = await Promise.all([
    isPluginEnabled(hubId, plugin),
    getSetting(hubId, `plugin.${plugin}.winding_down`).then((v) => v === "true"),
  ]);
  return { on, winding };
}

function view(
  entry: ReturnType<typeof pluginsWithPackages>[number],
  rows: readonly HubPluginRow[],
  verdicts: readonly PackageVerdict[],
  open: number,
  switches: { on: boolean; winding: boolean },
): PluginInstallView {
  const mine = rows.filter((r) => r.plugin === entry.plugin);
  const owner = mine.find((r) => r.package === entry.packages.find((p) => p.pkg.manifest.pluginSection)?.pkg.name) ?? mine[0];
  const mounted = entry.packages.every((p) => verdicts.find((v) => v.package === p.pkg.name)?.mounted);
  const state: InstallState = !mounted
    ? "unavailable"
    : !switches.on
      ? "removed"
      : switches.winding
        ? "winding_down"
        : "installed";
  const installed = state === "installed" || state === "winding_down";
  const packages = entry.packages.map((p): PluginPackageView => {
    const v = verdicts.find((x) => x.package === p.pkg.name);
    const holds = Object.fromEntries(p.pkg.manifest.tables.map((t) => [t.name, t.holds]));
    const record = mine.find((r) => r.package === p.pkg.name);
    const says = p.pkg.manifest.eventWords;
    const deployed = { name: p.pkg.displayName, caps: p.pkg.manifest.capabilities, holds, says };
    // What the hub approved, while it has the plugin; otherwise what Install would record.
    const approved = installed && record ? { name: p.pkg.displayName, caps: record.capabilities, holds, says } : deployed;
    const behind = installed && record && Boolean(v?.mounted) && compareVersions(record.version, p.pkg.version) < 0;
    return {
      package: p.pkg.name,
      version: installed && record ? record.version : p.pkg.version,
      display_name: p.pkg.displayName,
      type: p.type,
      grant: grantInPlainWords(approved),
      approved_at: v?.approvedAt ?? null,
      checked_at: v?.checkedAt ?? null,
      update: behind ? { version: p.pkg.version, ...grantChangesInPlainWords(approved, deployed) } : null,
      required_update:
        record?.upgraded_by === "system:required" && record.upgraded_from && record.upgraded_at
          ? { from: record.upgraded_from, to: record.version, at: record.upgraded_at }
          : null,
      auto_update:
        record?.upgraded_by === AUTO_UPDATE_ACTOR && record.upgraded_from && record.upgraded_at
          ? { from: record.upgraded_from, to: record.version, at: record.upgraded_at }
          : null,
    };
  });
  return {
    plugin: entry.plugin,
    name: entry.name,
    state,
    packages,
    open,
    wind_down_offered: hasDeadlines(entry.plugin),
    installed_at: owner?.installed_at ?? null,
    installed_by: owner?.installed_by ?? null,
    removed_at: owner?.removed_at ?? null,
    winding_down_since: owner?.winding_down_since ?? null,
    update_available: packages.some((p) => p.update !== null),
  };
}

/**
 * Every package-provided plugin on the hub in scope, for the Plugins page. A
 * hub never sees a package the catalog has not approved: one that is not
 * mounted is listed only when the hub has it installed, so the admin is told
 * why it is gone.
 */
export async function listPluginInstalls(): Promise<PluginInstallView[]> {
  await verifyPackages();
  const [rows, counts] = await Promise.all([readHubPlugins(currentHubId()), countLiveProcessesByPlugin()]);
  const verdicts = packageVerdicts();
  const entries = pluginsWithPackages();
  const switches = await Promise.all(entries.map((e) => switchesNow(e.plugin)));
  return entries
    .map((e, i) => view(e, rows, verdicts, (counts as Record<string, number>)[e.plugin] ?? 0, switches[i]))
    .filter((v) => v.state !== "unavailable" || (v.installed_at !== null && v.removed_at === null));
}

async function one(plugin: string): Promise<PluginInstallView> {
  const found = (await listPluginInstalls()).find((p) => p.plugin === plugin);
  if (!found) throw new NotFoundError("No such plugin on this hub.", "unknown_plugin");
  return found;
}

/** The section order without this plugin's sections, when it is switched off (navigation slice). */
async function sectionOrderWithout(plugin: string): Promise<Array<{ key: string; value: string }>> {
  const order = orderAfterSwitchingOff({
    stored: await getSetting(currentHubId(), KEYS.NAV_SECTION_ORDER),
    switchedOff: [plugin],
    types: processTypeDisplays(),
  });
  return order === null ? [] : [{ key: KEYS.NAV_SECTION_ORDER, value: order }];
}

async function change(plugin: string, kind: PluginChange, actor: string): Promise<void> {
  const hubId = currentHubId();
  const settings: Array<{ key: string; value: string | null }> =
    kind === "install"
      ? [{ key: `plugin.${plugin}.enabled`, value: "true" }, { key: `plugin.${plugin}.winding_down`, value: null }]
      : kind === "wind_down"
        ? [{ key: `plugin.${plugin}.winding_down`, value: "true" }]
        : [
            { key: `plugin.${plugin}.enabled`, value: "false" },
            { key: `plugin.${plugin}.winding_down`, value: null },
            ...(await sectionOrderWithout(plugin)),
          ];
  const packages =
    kind === "install"
      ? loadedPackages()
          .filter((p) => p.plugin === plugin)
          .map((p) => ({ package: p.pkg.name, version: p.pkg.version, capabilities: p.pkg.manifest.capabilities }))
      : [];
  await applyPluginChange(hubId, { plugin, change: kind, packages, settings, actor });
  invalidateHubSettings(hubId);
}

/** Install a plugin: record each package's version and grant, and switch it on. */
export async function installPlugin(plugin: string, actor: { id: string; audit: string }): Promise<PluginInstallView> {
  const current = await one(plugin);
  if (current.state === "unavailable") {
    throw new ConflictError("This plugin is not available on this hub right now. Civic.Social has been told.", "plugin_unavailable");
  }
  if (current.state === "installed") return current;
  await change(plugin, "install", actor.id);
  await recordHubAdminAudit({
    actor: actor.audit,
    action: "plugin.install",
    before: { state: current.state },
    after: { plugin: current.name, state: "installed", packages: current.packages.map((p) => `${p.package}@${p.version}`) },
  });
  return one(plugin);
}

/**
 * Update a plugin: record the version this deployment runs, and its grant,
 * for each of its packages the hub is behind on (ADR-015). Its admin has read
 * what changes; the hub's seams allow it from this request on.
 */
export async function updatePlugin(plugin: string, actor: { id: string; audit: string }): Promise<PluginInstallView> {
  const current = await one(plugin);
  if (current.state !== "installed" && current.state !== "winding_down") {
    throw new ConflictError("Install this plugin first; it installs at the newest version.", "plugin_not_installed");
  }
  const behind = current.packages.filter((p) => p.update !== null);
  if (behind.length === 0) return current;
  const packages = loadedPackages()
    .filter((p) => behind.some((b) => b.package === p.pkg.name))
    .map((p) => ({ package: p.pkg.name, version: p.pkg.version, capabilities: p.pkg.manifest.capabilities }));
  await applyPluginChange(currentHubId(), { plugin, change: "upgrade", packages, settings: [], actor: actor.id });
  invalidateHubSettings(currentHubId());
  await recordHubAdminAudit({
    actor: actor.audit,
    action: "plugin.update",
    before: { versions: behind.map((b) => `${b.package}@${b.version}`) },
    after: {
      plugin: current.name,
      version: packages[0]!.version,
      versions: packages.map((p) => `${p.package}@${p.version}`),
      adds: behind.flatMap((b) => b.update!.adds),
      drops: behind.flatMap((b) => b.update!.drops),
    },
  });
  return one(plugin);
}

/** Whether automatic updates are on for this deployment (CIVIC_PLUGIN_AUTO_UPDATE=off turns them off). */
export function autoUpdateEnabled(): boolean {
  return (env.CIVIC_PLUGIN_AUTO_UPDATE ?? "").toLowerCase() !== "off";
}

interface BehindPlugin {
  plugin: string;
  name: string;
  /** Each package the hub is behind on: its recorded version, and the deployment's package. */
  behind: Array<{ from: string; pkg: ReturnType<typeof loadedPackages>[number]["pkg"] }>;
  /** Some package's new version asks for something beyond the grant the hub recorded. */
  asksMore: boolean;
  /** When Civic.Social approved the versions it is behind on (the newest), or null. */
  approvedAt: string | null;
}

/**
 * Each plugin installed on the hub in scope (or winding down), with every
 * package mounted here, whose record is behind the deployment on some package.
 */
async function behindPlugins(): Promise<BehindPlugin[]> {
  await verifyPackages();
  const hubId = currentHubId();
  const rows = await readHubPlugins(hubId);
  const verdicts = packageVerdicts();
  const out: BehindPlugin[] = [];
  for (const entry of pluginsWithPackages()) {
    const mine = rows.filter((r) => r.plugin === entry.plugin && r.removed_at === null);
    // Read fresh (not the request's snapshot): this also runs before a request's settings are read.
    if (mine.length === 0 || !(await isPluginEnabled(hubId, entry.plugin))) continue;
    if (!entry.packages.every((p) => verdicts.find((v) => v.package === p.pkg.name)?.mounted)) continue;
    const behind = entry.packages.flatMap((p) => {
      const record = mine.find((r) => r.package === p.pkg.name);
      return record && compareVersions(record.version, p.pkg.version) < 0 ? [{ from: record.version, pkg: p.pkg, granted: record.capabilities }] : [];
    });
    if (behind.length === 0) continue;
    const approved = behind
      .map((b) => verdicts.find((v) => v.package === b.pkg.name)?.approvedAt)
      .filter((x): x is string => Boolean(x))
      .sort();
    out.push({
      plugin: entry.plugin,
      name: entry.name,
      behind: behind.map(({ from, pkg }) => ({ from, pkg })),
      asksMore: behind.some((b) => beyondGrant(b.pkg.manifest.capabilities, b.granted).length > 0),
      approvedAt: approved.at(-1) ?? null,
    });
  }
  return out;
}

/**
 * The close job's step (vote_close, every 15 minutes): each installed plugin
 * on the hub in scope that is behind the deployment, where no package's new
 * version asks for anything beyond the grant the hub recorded, is updated as
 * if its admin had pressed Update, recorded as system:auto-update. A plugin
 * where any package asks for more is left for the admin. Returns what was
 * updated; one plugin's failure is reported and does not stop the others.
 */
export async function autoUpdatePlugins(): Promise<Array<{ plugin: string; versions: string[] }>> {
  if (!autoUpdateEnabled()) return [];
  const hubId = currentHubId();
  const done: Array<{ plugin: string; versions: string[] }> = [];
  for (const p of await behindPlugins()) {
    if (p.asksMore) continue;
    try {
      const packages = p.behind.map((b) => ({ package: b.pkg.name, version: b.pkg.version, capabilities: b.pkg.manifest.capabilities }));
      const moved = await applyPluginChange(hubId, { plugin: p.plugin, change: "upgrade", packages, settings: [], actor: AUTO_UPDATE_ACTOR });
      if (moved === 0) continue;
      const versions = packages.map((x) => `${x.package}@${x.version}`);
      await recordHubAdminAudit({
        actor: AUTO_UPDATE_ACTOR,
        action: "plugin.update",
        before: { versions: p.behind.map((b) => `${b.pkg.name}@${b.from}`) },
        after: { plugin: p.name, version: packages[0]!.version, versions, adds: [], reason: "it asks for nothing beyond what the hub approved" },
      });
      done.push({ plugin: p.plugin, versions });
    } catch (err) {
      reportError("plugin.auto_update", `could not update ${p.plugin} by itself`, { hub: hubId, plugin: p.plugin }, err);
    }
  }
  if (done.length > 0) invalidateHubSettings(hubId);
  return done;
}

/** How long a failed check waits before a later request tries again. */
const ON_SIGHT_RETRY_MS = 5 * 60_000;
/** Per hub and set of mounted versions (with when each was approved, so an approval again counts as new): checked ("done"), running, or the time it failed. */
const onSight = new Map<string, "done" | Promise<void> | number>();

/**
 * autoUpdatePlugins on the hub in scope, once per server for each set of
 * mounted versions (2026-12-11): the first request a hub makes after this
 * server sees a newly approved version takes the updates that ask for nothing
 * new, before the request is served. Concurrent requests share one check; a
 * failure is reported and tried again after five minutes. Never throws.
 */
export async function autoUpdateOnSight(): Promise<void> {
  const hubId = currentHubIdOrNull();
  if (!hubId || !autoUpdateEnabled()) return;
  const mounted = packageVerdicts()
    .filter((v) => v.mounted)
    .map((v) => `${v.package}@${v.version}@${v.approvedAt ?? ""}`)
    .join(",");
  if (mounted === "") return;
  const key = `${hubId}|${mounted}`;
  const seen = onSight.get(key);
  if (seen === "done") return;
  if (typeof seen === "number" && Date.now() - seen < ON_SIGHT_RETRY_MS) return;
  if (seen instanceof Promise) return seen;
  const run = autoUpdatePlugins().then(
    () => void onSight.set(key, "done"),
    (err: unknown) => {
      onSight.set(key, Date.now());
      reportError("plugin.auto_update", "could not check this hub's plugin updates", { hub: hubId }, err);
    },
  );
  onSight.set(key, run);
  return run;
}

/** Forget which hubs were checked (tests). */
export function resetAutoUpdateOnSight(): void {
  onSight.clear();
}

/**
 * Updates waiting for an admin on the hub in scope, for the Admin digest's
 * line: one per plugin whose new version would be able to do something new
 * (with automatic updates off, every one), with the version it waits on and
 * when Civic.Social approved it.
 */
export async function pendingPluginUpdates(): Promise<
  Array<{ plugin: string; name: string; version: string; approved_at: string | null; asks_more: boolean }>
> {
  const auto = autoUpdateEnabled();
  return (await behindPlugins())
    .filter((p) => p.asksMore || !auto)
    .map((p) => ({ plugin: p.plugin, name: p.name, version: p.behind[0]!.pkg.version, approved_at: p.approvedAt, asks_more: p.asksMore }));
}

/**
 * Remove a plugin: "stop" switches it off now; "wind_down" lets nothing new
 * start, and lets what is open run to its close first. A plugin whose items
 * never close winds down too (design pass, decision 14, 2026-10-29): nothing
 * new, the existing ones stay as they are, and it stays winding down until
 * the admin stops it.
 */
export async function removePlugin(
  plugin: string,
  mode: unknown,
  actor: { id: string; audit: string },
): Promise<PluginInstallView> {
  if (mode !== "stop" && mode !== "wind_down") throw new ValidationError('Send { "mode": "stop" } or { "mode": "wind_down" }.');
  // A plugin the space type requires stays (kernel rule 6).
  if (pluginRequired(plugin)) throw new ValidationError(`A ${currentSpaceType().displayName} needs this plugin, so it cannot be removed.`);
  const current = await one(plugin);
  if (current.state === "removed" || current.state === "unavailable") return current;
  // With deadlines and nothing open, there is nothing to wait for: it stops now.
  if (mode === "wind_down" && current.wind_down_offered && current.open === 0) mode = "stop";
  await change(plugin, mode === "stop" ? "stop" : "wind_down", actor.id);
  await recordHubAdminAudit({
    actor: actor.audit,
    action: mode === "stop" ? "plugin.remove" : "plugin.wind_down",
    before: { state: current.state, open: current.open },
    after: { plugin: current.name, state: mode === "stop" ? "removed" : "winding_down" },
  });
  return one(plugin);
}

/**
 * The close job's last step (vote_close, every 15 minutes): each plugin
 * winding down on the hub in scope whose last open process has closed is
 * switched off. Returns the plugins switched off.
 */
export async function finishWindDowns(): Promise<string[]> {
  // Only a plugin whose items close ends by itself; one whose items never
  // close stays winding down until the admin stops it.
  const winding = pluginsWithPackages().filter(
    (e) => hasDeadlines(e.plugin) && isPluginWindingDownSync(e.plugin) && isPluginEnabledSync(e.plugin),
  );
  if (winding.length === 0) return [];
  const counts = (await countLiveProcessesByPlugin()) as Record<string, number>;
  const done: string[] = [];
  for (const e of winding) {
    if ((counts[e.plugin] ?? 0) > 0) continue;
    try {
      await change(e.plugin, "wound_down", "system:wind-down");
      await recordHubAdminAudit({
        actor: "system:wind-down",
        action: "plugin.remove",
        before: { state: "winding_down", open: 0 },
        after: { plugin: e.name, state: "removed", reason: "the last open item closed" },
      });
      done.push(e.plugin);
    } catch (err) {
      reportError("plugin.wind_down", `could not finish winding down ${e.plugin}`, { hub: currentHubId(), plugin: e.plugin }, err);
    }
  }
  return done;
}
