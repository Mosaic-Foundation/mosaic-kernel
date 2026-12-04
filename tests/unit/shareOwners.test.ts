// The framework draws the share row on every type's item page except where the
// type draws its own (ui/src/components/shareSlot.tsx). The shipped types that
// draw their own are listed in the kernel until their packages say so
// themselves; this keeps that list exact, so a package that stops drawing its
// own row is not left with none, and one that starts is not left with two
// rows during loading.

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join, resolve } from "path";
import { SHIPPED_OWN_SHARE, frameworkShares } from "../../ui/src/components/shareOwners";

const PACKAGES = resolve(__dirname, "../../packages");

function uiSources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "ui") out.push(...uiSources(full));
    } else if (/\.tsx$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

function drawsOwnShare(pkg: string): boolean {
  return uiSources(join(PACKAGES, pkg)).some((f) => /<ShareButton\b/.test(readFileSync(f, "utf-8")));
}

/** The type a package's UI module is for (its `ProcessUi`'s `type`). */
function uiType(pkg: string): string {
  const src = readFileSync(join(PACKAGES, pkg, "ui.tsx"), "utf-8");
  const m = src.match(/:\s*ProcessUi\s*=\s*\{\s*type:\s*"([^"]+)"/);
  if (!m) throw new Error(`${pkg}/ui.tsx: no ProcessUi type found`);
  return m[1];
}

describe("which types draw their own share row", () => {
  const packages = readdirSync(PACKAGES).filter((d) => statSync(join(PACKAGES, d)).isDirectory());

  it("lists exactly the shipped packages whose pages draw a ShareButton", () => {
    const own = packages.filter(drawsOwnShare).map(uiType).sort();
    expect([...SHIPPED_OWN_SHARE].sort()).toEqual(own);
  });

  it("draws the framework's row for Events and Word cloud", () => {
    expect(packages.map(uiType)).toEqual(expect.arrayContaining(["civic.event", "civic.wordcloud"]));
    expect(frameworkShares("civic.event", undefined)).toBe(true);
    expect(frameworkShares("civic.wordcloud", undefined)).toBe(true);
  });

  it("never for a type that says it shares on its own, or a shipped one that does", () => {
    expect(frameworkShares("example.later", "own")).toBe(false);
    expect(frameworkShares("example.later", undefined)).toBe(true);
    expect(frameworkShares("civic.vote", undefined)).toBe(false);
  });
});
