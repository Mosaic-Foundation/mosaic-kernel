// Which types draw their own share row (shareSlot.tsx says why). Plain data,
// apart from the components, so the test that keeps the list exact against
// packages/ reads it without React.

/**
 * The types shipped with the hub whose pages draw their own ShareButton and
 * decide when to show it. Each would say `share: "own"` in its own UI module;
 * that is a change to each package (a version and a catalog entry apiece), so
 * until those packages next change the kernel says it for them here.
 * tests/unit/shareOwners.test.ts keeps this list exact against packages/.
 */
export const SHIPPED_OWN_SHARE: ReadonlySet<string> = new Set([
  "civic.announcement",
  "civic.brief",
  "civic.meeting_summary",
  "civic.news",
  "civic.polis_deliberation",
  "civic.project",
  "civic.proposal",
  "civic.vote",
]);

/** Whether the framework draws a type's share row (not when the type draws its own). */
export function frameworkShares(type: string, share: "own" | undefined): boolean {
  return share !== "own" && !SHIPPED_OWN_SHARE.has(type);
}
