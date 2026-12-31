// The Roundup job (hourly, per hub with the feature on): on the hub's chosen
// day, from 8 in the morning hub time, make the roundup and email the hub's
// admins the link, the text to paste and the places to share it to. A day
// with nothing to list makes nothing and sends nothing.
//
// "Make one now" on the Plugins panel runs the same build at once, on any
// day, without the email: the admin is already looking at it.

import type { FeatureHost, PublicActivityItem } from "../../src/sdk/index.js";
import {
  buildSections,
  closingWindowMs,
  isEmpty,
  localDay,
  periodStart,
  roundupDue,
  ROUNDUP_KINDS,
  STILL_OPEN_MAX,
  STILL_OPEN_TYPES,
  type Day,
  type Interval,
  type Issue,
} from "./build.js";
import type { RoundupStore } from "./store.js";

export interface JobDeps {
  host: Pick<FeatureHost, "publicActivity" | "closingSoon" | "openItems">;
  store: RoundupStore;
  timeZone: string;
  interval: Interval;
  day: Day;
  /** Emails the admins about a new roundup; returns how many were sent. */
  announce?: (issue: Issue) => Promise<number>;
}

async function activitySince(host: JobDeps["host"], since: string): Promise<PublicActivityItem[]> {
  const items: PublicActivityItem[] = [];
  let from = since;
  for (let page = 0; page < 10; page++) {
    const got = await host.publicActivity(from, { kinds: ROUNDUP_KINDS, limit: 500 });
    items.push(...got.items);
    if (!got.cursor) break;
    from = got.cursor;
  }
  return items;
}

/** Build the roundup for `now` and save it; null when there is nothing to list. */
export async function makeRoundup(deps: JobDeps, now: Date): Promise<Issue | null> {
  const last = await deps.store.latest();
  const id = localDay(now, deps.timeZone);
  // A second one on the same day replaces the first, and covers its period.
  const lastTo = last && last.id !== id ? last.period_to : (await previousTo(deps.store, id)) ?? null;
  const from = periodStart(deps.interval, now, lastTo);
  const [activity, closing, open] = await Promise.all([
    activitySince(deps.host, from),
    deps.host.closingSoon(closingWindowMs(deps.interval)),
    // More than the cap: some are already listed as closing soon or new.
    deps.host.openItems(STILL_OPEN_TYPES, STILL_OPEN_MAX * 3),
  ]);
  const sections = buildSections(activity, closing, open);
  if (isEmpty(sections)) return null;
  const issue: Issue = { id, period_from: from, period_to: now.toISOString(), published_at: now.toISOString(), sections, shared: {} };
  await deps.store.save(issue);
  return (await deps.store.issue(id)) ?? issue;
}

/** The end of the roundup before the one made on `id`, when `id` already has one. */
async function previousTo(store: RoundupStore, id: string): Promise<string | null> {
  const recent = await store.recent(2);
  const before = recent.find((r) => r.id !== id);
  return before?.period_to ?? null;
}

export interface JobResult {
  made: boolean;
  id?: string;
  emailed?: number;
  /** Why nothing was made this run. */
  skipped?: "not due" | "nothing new";
}

export async function runRoundupJob(deps: JobDeps, now: Date): Promise<JobResult> {
  const last = await deps.store.latest();
  const due = roundupDue(
    { interval: deps.interval, day: deps.day, timeZone: deps.timeZone, checkedDay: await deps.store.checkedDay(), lastAt: last?.published_at ?? null },
    now,
  );
  if (!due.due) return { made: false, skipped: "not due" };
  // Looked at today, whatever it finds: the next hour does not look again.
  await deps.store.setCheckedDay(due.today);
  const issue = await makeRoundup(deps, now);
  if (!issue) return { made: false, skipped: "nothing new" };
  const emailed = deps.announce ? await deps.announce(issue) : 0;
  return { made: true, id: issue.id, emailed };
}
