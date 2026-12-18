// The release's side of first-party approvals (ADR-015 amendment, console
// slice): scripts/catalog-release-approve.ts decides, per package, whether the
// release may ask the console to approve it. Only a first-party package,
// with CI green on the released commit and a pending entry whose fingerprint
// is the files at that commit, is approved; everything else stays pending.

import { describe, expect, it } from "vitest";
import { ciEvidence, decide, isProductionConsole, isProductionTarget, type Candidate } from "../../scripts/catalog-release-approve.js";
import { planRelease, PRODUCTION_RELEASE_REFUSAL } from "../../src/operator/pluginCatalog.js";
import type { CatalogRow } from "../../src/db/pluginCatalog.js";
import { isFirstPartyName, releaseCommitOf } from "../../src/shared/firstParty.js";

const H = `sha256:${"a".repeat(64)}`;
const OTHER = `sha256:${"b".repeat(64)}`;
const events = (entries: Candidate["entries"], localHash = H): Candidate => ({
  name: "@civic-social/plugin-events",
  version: "0.4.5",
  localHash,
  entries,
});

describe("whether a release approves an entry", () => {
  it("green and matching: approved", () => {
    expect(decide(events([{ hash: H, status: "pending" }]), "success")).toEqual({ approve: true, hash: H });
  });

  it("CI red, running or missing: pending, saying which", () => {
    expect(decide(events([{ hash: H, status: "pending" }]), "failure")).toEqual({ approve: false, reason: "CI failed on this commit" });
    expect(decide(events([{ hash: H, status: "pending" }]), "running")).toMatchObject({ approve: false, reason: expect.stringContaining("not finished") });
    expect(decide(events([{ hash: H, status: "pending" }]), "missing")).toMatchObject({ approve: false, reason: expect.stringContaining("has not run") });
  });

  it("fingerprint mismatch: pending, naming both fingerprints", () => {
    const d = decide(events([{ hash: OTHER, status: "pending" }]), "success");
    expect(d.approve).toBe(false);
    expect(d).toMatchObject({ reason: expect.stringContaining("fingerprint mismatch") });
    expect((d as { reason: string }).reason).toContain(OTHER);
    expect((d as { reason: string }).reason).toContain(H);
  });

  it("third-party: pending, whatever CI says", () => {
    const d = decide({ ...events([{ hash: H, status: "pending" }]), name: "@someone/plugin-x" }, "success");
    expect(d).toEqual({ approve: false, reason: "not first-party: the operator approves it in the console" });
  });

  it("no entry, or a withdrawn one: pending", () => {
    expect(decide(events([]), "success")).toMatchObject({ approve: false, reason: expect.stringContaining("no catalog entry") });
    expect(decide(events([{ hash: H, status: "withdrawn" }]), "success")).toMatchObject({ approve: false, reason: expect.stringContaining("withdrawn") });
  });
});

describe("first-party names and release approvers", () => {
  it("is the @civic-social/ scope only", () => {
    expect(isFirstPartyName("@civic-social/plugin-events")).toBe(true);
    expect(isFirstPartyName("@civic-social-examples/plugin-straw-poll")).toBe(false);
    expect(isFirstPartyName("@test/plugin-unapproved")).toBe(false);
  });

  it("reads the commit from a release's approved_by, and none from a person's", () => {
    expect(releaseCommitOf("release@abc1234")).toBe("abc1234");
    expect(releaseCommitOf("operator@example.test")).toBeNull();
    expect(releaseCommitOf(null)).toBeNull();
  });
});

describe("production: a release approves nothing (Adam, 2026-12-17)", () => {
  it("knows the production database and console, and not dev's", () => {
    expect(isProductionTarget("postgresql://postgres.nfhyypwoporfggqcerli:x@aws-0-us-east-1.pooler.supabase.com:5432/postgres")).toBe(true);
    expect(isProductionTarget("postgresql://postgres:x@db.NFHYYPWOPORFGGQCERLI.supabase.co:5432/postgres")).toBe(true);
    expect(isProductionTarget("postgresql://postgres.urfmvqhzmamigssqwsya:x@aws-0-us-east-1.pooler.supabase.com:5432/postgres")).toBe(false);
    expect(isProductionConsole("https://console.mosaic.social")).toBe(true);
    expect(isProductionConsole("https://console.mosaic.social/")).toBe(true);
    expect(isProductionConsole("https://console.dev.mosaic.social")).toBe(false);
    expect(isProductionConsole(undefined)).toBe(false);
  });

  const row = { id: "r1", package: "@civic-social/plugin-events", version: "0.4.5", hash: H, status: "pending" } as unknown as CatalogRow;
  const req = [{ package: "@civic-social/plugin-events", version: "0.4.5", hash: H }];

  it("the hub keeps every entry pending on production, even a first-party, matching one", () => {
    expect(planRelease(req, [row], true)).toEqual([{ package: "@civic-social/plugin-events", version: "0.4.5", result: "pending", reason: PRODUCTION_RELEASE_REFUSAL }]);
  });

  it("dev still approves a first-party, matching, pending entry", () => {
    expect(planRelease(req, [row], false)).toEqual([{ package: "@civic-social/plugin-events", version: "0.4.5", result: "approve", row }]);
  });
});

describe("which CI vouches for the files", () => {
  const hub = (ci: "success" | "running" | "failure" | "missing") => ({ commit: "a".repeat(40), ci });
  const kernel = (ci: "success" | "running" | "failure" | "missing") => ({ commit: "b".repeat(40), ci });

  it("the hub commit when it is green", () => {
    expect(ciEvidence(hub("success"), kernel("success"))).toEqual(hub("success"));
  });

  it("the pinned kernel commit when the hub's CI is still running and the kernel's is green", () => {
    expect(ciEvidence(hub("running"), kernel("success"))).toEqual(kernel("success"));
    expect(ciEvidence(hub("missing"), kernel("success"))).toEqual(kernel("success"));
  });

  it("otherwise the hub commit, so the reason says what is missing", () => {
    expect(ciEvidence(hub("running"), kernel("running"))).toEqual(hub("running"));
    expect(ciEvidence(hub("running"), null)).toEqual(hub("running"));
    expect(ciEvidence(hub("failure"), kernel("success"))).toEqual(hub("failure"));
  });
});
