import { describe, expect, it } from "vitest";
import { batches, filterContent } from "./adminContentFilters";
import type { ContentItem } from "../services/api";

function item(over: Partial<ContentItem> & Pick<ContentItem, "id">): ContentItem {
  return {
    type: "civic.vote",
    type_label: "civic.vote",
    title: over.id,
    status: "active",
    is_sample: false,
    created_at: "2026-11-01T00:00:00.000Z",
    creator_name: null,
    path: `/votes/${over.id}`,
    waiting_for_admin: false,
    brief_id: null,
    source_id: null,
    ...over,
  };
}

const items = [
  item({ id: "v1", title: "Road paving vote" }),
  item({ id: "v2", status: "closed", is_sample: true }),
  item({ id: "b1", type: "civic.brief", waiting_for_admin: true }),
  item({ id: "m1", type: "civic.meeting_summary", waiting_for_admin: true, status: "finalized" }),
];
const all = { type: "all", status: "all", sample: "all" as const, waiting: false, query: "" };

describe("All content filters", () => {
  it("shows everything with no filter", () => {
    expect(filterContent(items, all).map((i) => i.id)).toEqual(["v1", "v2", "b1", "m1"]);
  });
  it("filters by type, status, sample, admin queue and title", () => {
    expect(filterContent(items, { ...all, type: "civic.vote" }).map((i) => i.id)).toEqual(["v1", "v2"]);
    expect(filterContent(items, { ...all, status: "closed" }).map((i) => i.id)).toEqual(["v2"]);
    expect(filterContent(items, { ...all, sample: "sample" }).map((i) => i.id)).toEqual(["v2"]);
    expect(filterContent(items, { ...all, sample: "real" }).map((i) => i.id)).toEqual(["v1", "b1", "m1"]);
    expect(filterContent(items, { ...all, waiting: true }).map((i) => i.id)).toEqual(["b1", "m1"]);
    expect(filterContent(items, { ...all, query: "  PAVING " }).map((i) => i.id)).toEqual(["v1"]);
  });
});

describe("batches", () => {
  it("splits a selection into requests the server takes", () => {
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(batches([], 50)).toEqual([]);
  });
});
