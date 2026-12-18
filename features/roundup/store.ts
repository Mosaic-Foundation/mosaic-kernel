// What the Roundup feature keeps, behind one interface: the database
// (through the feature's host, its own tables only) or memory (tests).

import type { FeatureHost } from "../../src/sdk/index.js";
import type { Issue } from "./build.js";

export interface RoundupStore {
  /** The newest roundup, or null when none was made. */
  latest(): Promise<Issue | null>;
  issue(id: string): Promise<Issue | null>;
  /** The newest roundups first, without their parts' lines. */
  recent(limit: number): Promise<Array<Pick<Issue, "id" | "period_from" | "period_to" | "published_at">>>;
  count(): Promise<number>;
  /** Save a roundup; one made the same day replaces that day's (its ticks are kept). */
  save(issue: Issue): Promise<void>;
  /** Tick a place off (or untick it) on one roundup. Null: no such roundup. */
  markShared(id: string, place: string, at: string | null): Promise<Record<string, string> | null>;
  checkedDay(): Promise<string | null>;
  setCheckedDay(day: string): Promise<void>;
}

type Row = Issue;
const COLUMNS = "id, period_from, period_to, published_at, sections, shared";

export function dbStore(host: Pick<FeatureHost, "db">): RoundupStore {
  const issues = () => host.db().from("roundup_issues");
  const marks = () => host.db().from("roundup_marks");
  const store: RoundupStore = {
    async latest() {
      const rows = await issues().select<Row>(COLUMNS).order("published_at", { ascending: false }).limit(1);
      return rows[0] ?? null;
    },
    async issue(id) {
      return (await issues().select<Row>(COLUMNS).eq("id", id).maybeSingle()) ?? null;
    },
    async recent(limit) {
      return issues()
        .select<Pick<Issue, "id" | "period_from" | "period_to" | "published_at">>("id, period_from, period_to, published_at")
        .order("published_at", { ascending: false })
        .limit(limit);
    },
    async count() {
      const rows = await issues().select<{ id: string }>("id").limit(10_000);
      return rows.length;
    },
    async save(issue) {
      const old = await store.issue(issue.id);
      const row = { ...issue, shared: { ...(old?.shared ?? {}), ...issue.shared } };
      if (old) await issues().update(row).eq("id", issue.id);
      else await issues().insert(row);
    },
    async markShared(id, place, at) {
      const old = await store.issue(id);
      if (!old) return null;
      const shared = { ...old.shared };
      if (at) shared[place] = at;
      else delete shared[place];
      await issues().update({ shared }).eq("id", id);
      return shared;
    },
    async checkedDay() {
      const row = await marks().select<{ checked_day: string }>("checked_day").maybeSingle();
      return row?.checked_day ?? null;
    },
    async setCheckedDay(day) {
      const at = new Date().toISOString();
      const moved = await marks().update({ checked_day: day, updated_at: at }).select<{ checked_day: string }>("checked_day");
      if (moved.length === 0) await marks().insert({ checked_day: day, updated_at: at });
    },
  };
  return store;
}

/** The same in memory, for tests. */
export function memoryStore(): RoundupStore & { all: Issue[] } {
  const all: Issue[] = [];
  let checked: string | null = null;
  const sorted = () => [...all].sort((a, b) => b.published_at.localeCompare(a.published_at));
  const store = {
    all,
    async latest() {
      return sorted()[0] ?? null;
    },
    async issue(id: string) {
      return all.find((i) => i.id === id) ?? null;
    },
    async recent(limit: number) {
      return sorted()
        .slice(0, limit)
        .map(({ id, period_from, period_to, published_at }) => ({ id, period_from, period_to, published_at }));
    },
    async count() {
      return all.length;
    },
    async save(issue: Issue) {
      const at = all.findIndex((i) => i.id === issue.id);
      if (at >= 0) all[at] = { ...issue, shared: { ...all[at].shared, ...issue.shared } };
      else all.push(issue);
    },
    async markShared(id: string, place: string, when: string | null) {
      const issue = all.find((i) => i.id === id);
      if (!issue) return null;
      if (when) issue.shared[place] = when;
      else delete issue.shared[place];
      return { ...issue.shared };
    },
    async checkedDay() {
      return checked;
    },
    async setCheckedDay(day: string) {
      checked = day;
    },
  };
  return store;
}
