// The console's Activity section (ADR-016): every live hub's numbers for the
// past week, month (30 days), quarter (90) and year (365), each ending today
// in that hub's time zone, and since launch; the report each hub's admin
// sees, exact (the operator is a platform admin), and the hubs' sum. Rolling
// windows, not calendar periods, so the 1st of a month never reads all zeros. Per-hub drill-down is the renderer's:
// each hub carries its by-type rows. Counts only.

import { isPluginEnabledSync, type FeatureConsoleSection, type FeatureHost } from "../../src/sdk/index.js";
import { ROLLING_KINDS } from "./periods.js";
import { buildReport, type Report } from "./report.js";
import type { ConsoleActivity, ConsoleHubActivity, ConsoleKind } from "./types.js";

const KINDS: readonly ConsoleKind[] = [...ROLLING_KINDS, "all"];

const ZERO: Report["totals"] = { new_residents: 0, active_residents: 0, processes_created: 0, processes_closed: 0, participations: 0, outcomes: 0 };

/** Hubs read at once. */
const AT_ONCE = 5;

export function consoleSection(host: FeatureHost): FeatureConsoleSection {
  return {
    id: "activity",
    name: "Activity",
    async load({ now, hubs, inHub }): Promise<ConsoleActivity> {
      // One scope per hub, its five reports inside it.
      const byHub: Array<Record<ConsoleKind, ConsoleHubActivity>> = [];
      for (let i = 0; i < hubs.length; i += AT_ONCE) {
        byHub.push(
          ...(await Promise.all(
            hubs.slice(i, i + AT_ONCE).map(async (h) => {
              const each = (report: Report | null, error?: string) =>
                Object.fromEntries(KINDS.map((k) => [k, { ...h, report, ...(error ? { error } : {}) }])) as Record<ConsoleKind, ConsoleHubActivity>;
              try {
                return await inHub(h.id, async () => {
                  if (!isPluginEnabledSync(host.featureId)) return each(null, "Activity is switched off on this hub");
                  const out = {} as Record<ConsoleKind, ConsoleHubActivity>;
                  for (const kind of KINDS) out[kind] = { ...h, report: await buildReport(host, { kind, at: null, exact: true, now }) };
                  return out;
                });
              } catch (err) {
                return each(null, (err as Error).message);
              }
            }),
          )),
        );
      }
      const periods = {} as ConsoleActivity["periods"];
      for (const kind of KINDS) {
        const rows = byHub.map((h) => h[kind]);
        const sum = { ...ZERO };
        for (const r of rows) {
          if (!r.report) continue;
          for (const k of Object.keys(sum) as Array<keyof typeof sum>) sum[k] = (sum[k] as number) + (r.report.totals[k] as number);
        }
        periods[kind] = { hubs: rows, sum };
      }
      return { periods };
    },
  };
}
