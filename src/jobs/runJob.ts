// Run one job across hubs: every active hub, or the one a manual run names.
//
// Each hub runs inside its own scope (forEachActiveHub), is skipped when its
// `plugin.<id>.enabled` is off, and is isolated: a throw becomes that hub's
// error and the next hub still runs. The result names every hub it looked at,
// so a log line says which hubs ran, which skipped and why.
//
// Each hub's run is also recorded in job_runs (src/services/jobRuns.ts) when
// it did something: the admin's plugin page shows it as the job's "last run",
// and the admin digest lists every failed or flagged one. What an outcome
// means is decided per job in src/jobs/describe.ts.

import type { HubJobSpec } from "./registry.js";
import type { JobOutcome, JobRunInput, JobRunner } from "./types.js";
import { forEachActiveHub } from "../services/cronHubs.js";
import { isPluginEnabledSync } from "../services/hubSettings.js";
import { recordJobRun } from "../services/jobRuns.js";
import { describeJobRun } from "./describe.js";
import { hubSlot, spreadSlot } from "./schedule.js";

export interface JobRunReport {
  /** The worst hub's status: 500 if any hub failed, else the highest. */
  status: number;
  hubs: Record<string, Record<string, unknown>>;
}

export async function runJobAcrossHubs(
  job: HubJobSpec,
  runner: JobRunner,
  input: JobRunInput & {
    onlyHub: string | null;
    /** An admin's "Run now" (registry.ts manualRun): the run log marks it, for the throttle. */
    manual?: boolean;
  },
): Promise<JobRunReport | { status: 404; error: string }> {
  // A job that spreads its hubs runs each in one of the day's runs only, when
  // this is a scheduled run (registry.ts spreadHubs).
  const slot = job.spreadHubs && !input.onlyHub && !input.force ? spreadSlot(job.schedule, input.now) : null;
  const runs = await forEachActiveHub<JobOutcome>(
    async (hub) => {
      if (slot && hubSlot(hub.id, slot.count) !== slot.index) {
        return {
          status: 200,
          body: { skipped: true, reason: `runs in run ${hubSlot(hub.id, slot.count) + 1} of ${slot.count} today` },
        };
      }
      if (job.plugin && !isPluginEnabledSync(job.plugin)) {
        return {
          status: 200,
          body: { skipped: true, reason: `plugin.${job.plugin}.enabled is off` },
        };
      }
      const started = new Date();
      let outcome: JobOutcome;
      try {
        outcome = await runner({ now: input.now, force: input.force, ...(input.manual ? { manual: true } : {}) });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const run = describeJobRun(job.id, null, message);
        if (run) await recordJobRun(job.id, started, run, { error: message, ...(input.manual ? { manual: true } : {}) });
        throw err;
      }
      const run = describeJobRun(job.id, outcome);
      if (run) await recordJobRun(job.id, started, run, input.manual ? { ...outcome.body, manual: true } : outcome.body);
      return outcome;
    },
    { onlyHub: input.onlyHub },
  );

  if (input.onlyHub && runs.length === 0) {
    return { status: 404, error: `no active hub "${input.onlyHub}"` };
  }

  const hubs: JobRunReport["hubs"] = {};
  let status = 200;
  for (const run of runs) {
    if (run.error !== undefined) {
      hubs[run.hub_id] = { error: run.error };
      status = 500;
    } else if (run.result) {
      hubs[run.hub_id] = run.result.body;
      status = Math.max(status, run.result.status);
    }
  }
  return { status, hubs };
}
