import { describe, it, expect } from "vitest";
import { buildPersonalItems, FOLLOW_KIND, REPLY_KIND } from "../../features/digest/service.js";

// One row per item, never two (Adam 2026-12-24): an item with a reply to the
// reader sits under "Replies to you" and carries its other news there.
const targets = {
  prop_a: { title: "Skate park at Riverside Park", href: "https://hub/proposal/prop_a" },
  prop_b: { title: "Community garden", href: "https://hub/proposal/prop_b" },
};
const followers = new Map([
  ["prop_a", new Set(["u_ann"])],
  ["prop_b", new Set(["u_ann"])],
]);
const reply = {
  id: "c9",
  actor: "u_bea",
  parent_author_id: "u_ann",
  target_id: "prop_a",
  author_label: "Bea",
  body_preview: "North side of the park.",
  timestamp: "2026-12-26T10:00:00Z",
};

describe("digest: personal rows, one per item", () => {
  it("folds a followed item's news into its reply row and lists it once", () => {
    const items = buildPersonalItems({
      user_id: "u_ann",
      replies: [reply],
      activity: [
        { target_id: "prop_a", what: "comment", actor: "u_bea", timestamp: reply.timestamp, answers: "u_ann" },
        { target_id: "prop_a", what: "comment", actor: "u_cal", timestamp: "2026-12-26T11:00:00Z" },
        { target_id: "prop_a", what: "edit", actor: "u_cal", timestamp: "2026-12-26T12:00:00Z" },
        { target_id: "prop_b", what: "comment", actor: "u_cal", timestamp: "2026-12-26T11:00:00Z" },
      ],
      followers,
      targets,
    });
    expect(items.map((i) => [i.kind, i.title])).toEqual([
      [REPLY_KIND, "Skate park at Riverside Park"],
      [FOLLOW_KIND, "Community garden"],
    ]);
    expect(items[0].summary).toBe(
      "Bea replied to your comment: \u201cNorth side of the park.\u201d Also: 1 new comment, and it was edited.",
    );
    expect(items[1].summary).toBe("1 new comment.");
  });

  it("a reply with no other news reads as before", () => {
    const [item] = buildPersonalItems({ user_id: "u_ann", replies: [reply], activity: [], followers, targets });
    expect(item.summary).toBe("Bea replied to your comment: \u201cNorth side of the park.\u201d");
  });
});
