// The admin's All content list and bulk archive (Adam, 2026-12-02): what the
// list shows, which briefs go with their source, and what a request may ask.

import { describe, expect, it } from "vitest";
import {
  BULK_ARCHIVE_MAX,
  buildContentList,
  checkBulkRequest,
  waitsForAdmin,
} from "../../src/services/contentCleanup.js";
import type { ContentRow } from "../../src/services/processRows.js";

function row(over: Partial<ContentRow> & Pick<ContentRow, "id" | "type">): ContentRow {
  return {
    title: over.id,
    status: "active",
    is_sample: false,
    added_in_demo: false,
    created_at: "2026-11-01T00:00:00.000Z",
    created_by: null,
    source_process_id: null,
    publication_status: null,
    approval_status: null,
    ...over,
  };
}

describe("All content list", () => {
  const rows: ContentRow[] = [
    row({ id: "vote_1", type: "civic.vote", status: "closed", created_by: "u1" }),
    row({ id: "brief_1", type: "civic.brief", source_process_id: "vote_1", publication_status: "pending" }),
    row({ id: "vote_2", type: "civic.vote", status: "archived" }),
    row({ id: "brief_2", type: "civic.brief", status: "finalized", source_process_id: "vote_2", publication_status: "published" }),
    row({ id: "brief_gone", type: "civic.brief", source_process_id: "vote_deleted", publication_status: "published" }),
    row({ id: "ms_1", type: "civic.meeting_summary", approval_status: "pending" }),
    row({ id: "sample_1", type: "civic.proposal", is_sample: true }),
    row({ id: "demo_1", type: "civic.proposal", is_sample: true, added_in_demo: true }),
    row({ id: "old_brief", type: "civic.brief", status: "archived", source_process_id: "vote_1" }),
  ];
  const list = buildContentList(rows, new Map([["u1", "Adam Lake"]]));
  const byId = new Map(list.items.map((i) => [i.id, i]));

  it("leaves archived items out", () => {
    expect(byId.has("vote_2")).toBe(false);
    expect(byId.has("old_brief")).toBe(false);
    expect(list.items).toHaveLength(7);
  });

  it("names the live brief of each source, which is archived along with it", () => {
    expect(byId.get("vote_1")?.brief_id).toBe("brief_1");
    expect(byId.get("brief_1")?.source_id).toBe("vote_1");
    expect(byId.get("ms_1")?.brief_id).toBeNull();
  });

  it("lists briefs whose source is archived or gone, so they can be tidied up", () => {
    expect(list.orphan_briefs.sort()).toEqual(["brief_2", "brief_gone"]);
  });

  it("marks samples and visitors' demo items, and what waits in an admin queue", () => {
    expect(byId.get("sample_1")?.is_sample).toBe(true);
    expect(byId.get("demo_1")?.is_sample).toBe(true);
    expect(byId.get("vote_1")?.is_sample).toBe(false);
    expect(byId.get("brief_1")?.waiting_for_admin).toBe(true);
    expect(byId.get("brief_2")?.waiting_for_admin).toBe(false);
    expect(byId.get("ms_1")?.waiting_for_admin).toBe(true);
  });

  it("shows the creator's name when known", () => {
    expect(byId.get("vote_1")?.creator_name).toBe("Adam Lake");
    expect(byId.get("ms_1")?.creator_name).toBeNull();
  });

  it("only briefs and meeting summaries wait for an admin", () => {
    expect(waitsForAdmin({ type: "civic.vote", publication_status: "pending", approval_status: "pending" })).toBe(false);
    expect(waitsForAdmin({ type: "civic.brief", publication_status: "approved", approval_status: null })).toBe(false);
  });
});

describe("bulk archive request", () => {
  it("needs ids and a reason", () => {
    expect(() => checkBulkRequest([], "x")).toThrow(/at least one/);
    expect(() => checkBulkRequest("vote_1", "x")).toThrow(/at least one/);
    expect(() => checkBulkRequest([1], "x")).toThrow(/at least one/);
    expect(() => checkBulkRequest(["vote_1"], "  ")).toThrow(/reason is required/);
    expect(() => checkBulkRequest(["vote_1"], "x".repeat(501))).toThrow(/500/);
  });

  it("takes at most one batch, counting each id once", () => {
    const many = Array.from({ length: BULK_ARCHIVE_MAX + 1 }, (_, i) => `p${i}`);
    expect(() => checkBulkRequest(many, "Cleanup")).toThrow(/at most/);
    expect(checkBulkRequest(["a", "a", "b"], " Cleanup ")).toEqual({ ids: ["a", "b"], reason: "Cleanup" });
  });
});
