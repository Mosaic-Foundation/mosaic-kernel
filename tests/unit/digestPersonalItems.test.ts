import { describe, it, expect } from "vitest";
import {
  assembleDigestForUser,
  buildPersonalItems,
  FOLLOW_KIND,
  REPLY_KIND,
  type FollowedActivity,
  type ReplyInWindow,
} from "../../features/digest/service.js";

// "Things you follow" (Adam 2026-12-24): one row per item, what happened as
// counts (no quotes, no names), never the same item twice, replies first.
const targets = {
  prop_a: { title: "Skate park at Riverside Park", href: "https://hub/proposal/prop_a" },
  prop_b: { title: "Community garden", href: "https://hub/proposal/prop_b" },
};
const followers = new Map([
  ["prop_a", new Set(["u_ann"])],
  ["prop_b", new Set(["u_ann", "u_bea"])],
]);
const reply = (over: Partial<ReplyInWindow> = {}): ReplyInWindow => ({
  id: "c9",
  actor: "u_bea",
  parent_author_id: "u_ann",
  target_id: "prop_a",
  author_label: "Bea",
  body_preview: "North side of the park.",
  timestamp: "2026-12-26T10:00:00Z",
  ...over,
});
const act = (over: Partial<FollowedActivity> = {}): FollowedActivity => ({
  target_id: "prop_b",
  what: "comment",
  actor: "u_cal",
  timestamp: "2026-12-26T11:00:00Z",
  ...over,
});
const build = (user_id: string, replies: ReplyInWindow[], activity: FollowedActivity[]) =>
  buildPersonalItems({ user_id, replies, activity, followers, targets });

describe("digest: Things you follow", () => {
  it("lists each item once, with its replies to you, comments and edits as counts", () => {
    const items = build(
      "u_ann",
      [reply(), reply({ id: "c10", actor: "u_cal" })],
      [
        act({ target_id: "prop_a", actor: "u_bea", answers: "u_ann" }),
        act({ target_id: "prop_a", actor: "u_bea", answers: "u_ann" }),
        act({ target_id: "prop_a" }),
        act({ target_id: "prop_a", what: "edit" }),
        act(),
        act({ timestamp: "2026-12-26T12:00:00Z" }),
      ],
    );
    expect(items.map((i) => [i.kind, i.title, i.pill_label, i.summary])).toEqual([
      [REPLY_KIND, "Skate park at Riverside Park", "Replies to you", "2 replies to you \u00b7 1 new comment \u00b7 Edited"],
      [FOLLOW_KIND, "Community garden", "Following", "2 new comments"],
    ]);
    expect(items[1].timestamp).toBe("2026-12-26T12:00:00Z");
  });

  it("never counts your own activity, and only followers hear of comments and edits", () => {
    expect(build("u_ann", [reply({ actor: "u_ann" })], [act({ actor: "u_ann" })])).toEqual([]);
    expect(build("u_dee", [], [act()])).toEqual([]);
    expect(build("u_ann", [reply({ target_id: "prop_gone" })], [])).toEqual([]);
  });

  it("an edit alone links to the page's edit history", () => {
    const [item] = build("u_bea", [], [act({ what: "edit" })]);
    expect(item.summary).toBe("Edited");
    expect(item.action_url).toBe("https://hub/proposal/prop_b#edits");
  });

  it("sends the digest for a reply alone, under Things you follow first", () => {
    const email = assembleDigestForUser({
      user: { id: "u_ann", email: "ann@example.test", created_at: "2026-01-01T00:00:00Z", last_digest_sent_at: null },
      events: [],
      hub: { hub_name: "Floyd", ui_base_url: "https://hub", postal_address: "", unsubscribe_url: "https://hub/u", manage_subscriptions_url: "https://hub/settings" },
      since: "2026-12-25T00:00:00Z",
      personal_items: build("u_ann", [reply()], []),
    });
    expect(email).not.toBeNull();
    expect(email!.text).toMatch(/THINGS YOU FOLLOW/);
    expect(email!.text).toMatch(/1 reply to you/);
    expect(email!.text).not.toMatch(/North side/);
  });
});
