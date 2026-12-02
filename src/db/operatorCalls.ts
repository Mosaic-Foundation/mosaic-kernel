// @civic-raw-client-importer: operator_calls is platform data: one deployment's operator API serves every hub, so no hub owns a row.
// The hub's own record of every operator API call (20261202160000; security
// audit 2026-11-14, H1 fix 1).
//
// The console keeps its own audit log, but that is the caller's word. This
// one is written by the hub for every call that presented the operator
// token, so a leaked token used straight against the hub still leaves a
// trace. Append-only in the database (no UPDATE or DELETE grant, and a
// trigger).
//
// Best-effort, like job_last_run: a row that cannot be written is logged
// loudly and never turns the call into a failure.

import { getDb } from "./client.js";

export type OperatorCallOutcome = "ok" | "refused" | "failed" | "not_found";

export interface OperatorCallRow {
  method: string;
  target_hub: string | null;
  actor: string | null;
  detail: Record<string, unknown> | null;
  outcome: OperatorCallOutcome;
  status: number;
  ip: string | null;
  duration_ms: number;
}

export interface OperatorCallView extends OperatorCallRow {
  id: number;
  at: string;
}

const COLUMNS = "id, at, method, target_hub, actor, detail, outcome, status, ip, duration_ms";

export async function recordOperatorCall(row: OperatorCallRow): Promise<void> {
  try {
    const { error } = await getDb().from("operator_calls").insert(row);
    if (error) throw new Error(error.message);
  } catch (err) {
    console.error(
      `[operator] could not record ${row.method} (${row.outcome}${row.target_hub ? `, ${row.target_hub}` : ""}): ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/** The newest calls first; optionally one hub's or one method's. */
export async function readOperatorCalls(opts: { limit?: number; hub?: string | null; method?: string | null } = {}): Promise<OperatorCallView[]> {
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 100), 1), 500);
  let query = getDb().from("operator_calls").select(COLUMNS).order("at", { ascending: false }).limit(limit);
  if (opts.hub) query = query.eq("target_hub", opts.hub);
  if (opts.method) query = query.eq("method", opts.method);
  const { data, error } = await query;
  if (error) throw new Error(`operator_calls read failed: ${error.message}`);
  return ((data ?? []) as Array<OperatorCallView & { id: number | string }>).map((r) => ({ ...r, id: Number(r.id) }));
}
