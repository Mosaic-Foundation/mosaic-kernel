// When a process ends, for the line under every process page's header
// (Adam, 2026-12-01: "the end date is not clear… it should be more
// prominent, saying ends January 9, 2027"). Before, each type put its own
// small line somewhere on the page ("Ends 1/9/2027" inside a conversation's
// card, "Vote closes on…" under a vote's description), or none.
//
// Read from the type's declared deadline (its descriptor's `deadline.source`,
// the same place the close job and the closing-soon cards read), so every
// type with a deadline gets the line with no change to its package, and a
// type without one (projects, briefs, announcements) gets nothing.

import { getProcess, asRead } from "./processService.js";
import { isPubliclyFetchable } from "./processLifecycle.js";
import { isProcessTypeEnabled } from "./pluginGate.js";
import { getManifest } from "../processes/registry.js";
import { readDeadline } from "./closeEarly.js";
import { readClosedEarly } from "../shared/closedEarly.js";
import type { ProcessStatus } from "../models/process.js";

export interface ProcessEnds {
  /**
   * What the line says: `open` "Ends …", `ended` "Ended …" (closed at its
   * deadline), `closed_early` "Closed …" (an admin closed it before), or
   * null for no line (no deadline, not started, or under review).
   */
  state: "open" | "ended" | "closed_early" | null;
  /** The instant the line names (ISO), or null with no line. */
  at: string | null;
}

const OPEN: ReadonlySet<ProcessStatus> = new Set(["proposed", "threshold_met", "active"]);
const ENDED: ReadonlySet<ProcessStatus> = new Set(["closed", "finalized"]);

const NONE: ProcessEnds = { state: null, at: null };

/** The line's state from what is stored. Pure, so it is tested without a database. */
export function endsOf(
  status: ProcessStatus,
  endsAt: string | null,
  closedEarly: unknown,
  now: number = Date.now(),
): ProcessEnds {
  if (ENDED.has(status)) {
    const early = readClosedEarly(closedEarly);
    if (early) return { state: "closed_early", at: early.at };
    // Ended without a close-early record before its date (a proposal taken
    // forward early, say): no date to name that would be true.
    if (endsAt && Date.parse(endsAt) <= now) return { state: "ended", at: endsAt };
    return NONE;
  }
  if (OPEN.has(status) && endsAt) return { state: "open", at: endsAt };
  return NONE;
}

/**
 * The line for one process, or undefined when it is not addressable (the same
 * lifecycle and plugin gates as its page). A date and nothing else: no
 * account, no content.
 */
export async function readProcessEnds(id: string): Promise<ProcessEnds | undefined> {
  const stored = await getProcess(id);
  if (!stored || !isPubliclyFetchable(stored.status)) return undefined;
  if (!isProcessTypeEnabled(stored.definition.type)) return undefined;
  const deadline = getManifest(stored.definition.type)?.descriptor.deadline;
  if (!deadline) return NONE;
  // Past its deadline and not closed by the job yet, it reads as closed.
  const process = await asRead(stored);
  const endsAt = await readDeadline(deadline.source, process);
  return endsOf(process.status, endsAt, (process.state as Record<string, unknown> | null)?.closed_early);
}
