/**
 * `npm audit --audit-level=high`, with a short list of named, dated exceptions.
 *
 *   npx tsx scripts/check-audit.ts          # the backend (this folder)
 *   npx tsx scripts/check-audit.ts ui       # the UI
 *
 * CI's "Backend audit" and "UI audit" steps run this. A high or critical
 * advisory fails the step, exactly as `npm audit --audit-level=high` did,
 * unless it is in EXCEPTIONS below. npm audit has no way to ignore one
 * advisory, which is why this script exists.
 *
 * An exception is for an advisory with no patched version to move to (so an
 * `overrides` entry in package.json cannot fix it) and must say why and until
 * when. It stops applying on its `until` date, so the step fails again and
 * someone looks. An exception that no longer matches anything in the audit
 * also fails the step: the fix has arrived, so delete the entry.
 *
 * Moderate and low advisories are listed by `npm audit` and do not fail CI,
 * as before.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";

interface AuditException {
  /** The advisory's GHSA id, as in its github.com/advisories URL. */
  id: string;
  reason: string;
  /** YYYY-MM-DD. From this date the exception no longer applies. */
  until: string;
  /** Which audit it is for: "backend" (this folder) or "ui"; both when left out. */
  only?: "backend" | "ui";
}

// None right now. GHSA-fc5q-39xc-vjpf (picomatch <=4.0.7, via vite and vitest)
// was excepted from 2026-11-17 to 2026-11-18, when npm audit stopped matching
// it against picomatch 4.0.7 (the installed version), so it was deleted here.
//
// 2026-12-24: three advisories in cheerio's own dependencies. cheerio 1.2.0 is
// the newest and asks for domutils ^3 and parse5 ^7; the fixed versions are
// domutils 4.1 and parse5 8.1, majors cheerio has not moved to, so an
// override would run it on parsers it was never tested with (link previews,
// News Sync and meeting summaries read pages with it). All three are slowness
// on a hostile, very large or deeply nested page, never code running. Until
// cheerio moves, or the date, whichever is first. (es-toolkit's advisory the
// same day is fixed by an `overrides` entry: 1.54.0 is a minor release.)
const CHEERIO_DEPS = "cheerio 1.2.0 (newest) pins the major below the fix; slowness on a hostile page only, never code execution";
const EXCEPTIONS: AuditException[] = [
  { id: "GHSA-42h4-gpjh-8xhf", reason: `domutils: ${CHEERIO_DEPS}`, until: "2027-01-31", only: "backend" },
  { id: "GHSA-67qx-9g9r-35qr", reason: `domutils: ${CHEERIO_DEPS}`, until: "2027-01-31", only: "backend" },
  // In the UI it comes with jsdom, which only the UI's unit tests run.
  { id: "GHSA-wp8c-jm64-5g84", reason: `parse5: ${CHEERIO_DEPS}; in the UI, jsdom (tests only)`, until: "2027-01-31" },
];

const BLOCKING = new Set(["high", "critical"]);

interface Advisory {
  source?: number;
  name?: string;
  title?: string;
  url?: string;
  severity?: string;
  range?: string;
}

const dir = path.resolve(process.argv[2] ?? ".");
const today = new Date().toISOString().slice(0, 10);

const run = spawnSync("npm", ["audit", "--json"], { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
let report: { vulnerabilities?: Record<string, { via: (Advisory | string)[] }> };
try {
  report = JSON.parse(run.stdout);
} catch {
  console.error(`[check-audit] npm audit in ${dir} did not return JSON (exit ${run.status}).`);
  console.error(run.stderr || run.stdout);
  process.exit(1);
}

// Each advisory once, from the `via` entries that are advisories rather than
// package names (a package is "high" only because of an advisory below it).
const advisories = new Map<string, Advisory>();
for (const vuln of Object.values(report.vulnerabilities ?? {})) {
  for (const via of vuln.via) {
    if (typeof via === "string" || !via.url) continue;
    advisories.set(via.url, via);
  }
}

const ghsa = (a: Advisory) => a.url?.split("/").pop() ?? "";
const which = path.basename(dir) === "ui" ? "ui" : "backend";
const mine = EXCEPTIONS.filter((e) => !e.only || e.only === which);
const active = mine.filter((e) => e.until > today);
const expired = mine.filter((e) => e.until <= today);

const failures: string[] = [];
const excused: string[] = [];
for (const a of advisories.values()) {
  if (!BLOCKING.has(a.severity ?? "")) continue;
  const line = `${a.severity} ${a.name} ${a.range ?? ""}: ${a.title} (${a.url})`;
  if (active.some((e) => e.id === ghsa(a))) excused.push(line);
  else failures.push(line);
}

const found = new Set([...advisories.values()].map(ghsa));
for (const e of active) {
  if (!found.has(e.id)) {
    failures.push(`exception ${e.id} matches nothing in this audit any more: the fix is in, delete it from scripts/check-audit.ts`);
  }
}
for (const e of expired) {
  if (found.has(e.id)) failures.push(`exception ${e.id} expired on ${e.until}: check for a patched release, then fix or re-date it`);
}

for (const line of excused) console.log(`[check-audit] excepted (temporary): ${line}`);
if (failures.length > 0) {
  console.error(`[check-audit] ${dir}: ${failures.length} problem(s):`);
  for (const f of failures) console.error(`  ${f}`);
  console.error("Run `npm audit` there for the full report.");
  process.exit(1);
}
console.log(`[check-audit] ${dir}: no high or critical advisories outside the exceptions.`);
