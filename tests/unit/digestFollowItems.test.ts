import { describe, it, expect } from "vitest";
import { assembleDigestForUser, buildFollowItems, FOLLOW_KIND, type FollowedActivity } from "../../features/digest/service.js";

const targets = { prop_a: { title: "Skate park at Riverside Park", href: "https://hub/proposal/prop_a" } };
const followers = new Map([["prop_a", new Set(["u_ann", "u_bea"])]]);
const act = (over: Partial<FollowedActivity> = {}): FollowedActivity => ({
  target_id: "prop_a",
  what: "comment",
  actor: "u_cal",
  timestamp: "2026-12-26T10:00:00Z",
  ...over,
});

describe("digest: 'Things you follow' (2026-12-24)", () => {
  it("gives a follower one row per item, however much happened", () => {
    const items = buildFollowItems({
      user_id: "u_ann",
      activity: [act(), act({ timestamp: "2026-12-26T11:00:00Z" }), act({ what: "edit", timestamp: "2026-12-26T09:00:00Z" })],
      followers,
      targets,
    });
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe(FOLLOW_KIND);
    expect(items[0].pill_label).toBe("Following");
    expect(items[0].summary).toBe("2 new comments, and it was edited. Every change is kept on the page.");
    expect(items[0].timestamp).toBe("2026-12-26T11:00:00Z");
  });

  it("says nothing to non-followers, of your own activity, or of replies to you (those are under Replies to you)", () => {
    expect(buildFollowItems({ user_id: "u_dee", activity: [act()], followers, targets })).toEqual([]);
    expect(buildFollowItems({ user_id: "u_ann", activity: [act({ actor: "u_ann" })], followers, targets })).toEqual([]);
    expect(buildFollowItems({ user_id: "u_ann", activity: [act({ answers: "u_ann" })], followers, targets })).toEqual([]);
  });

  it("an edit alone links to the page's edit history", () => {
    const [item] = buildFollowItems({ user_id: "u_bea", activity: [act({ what: "edit" })], followers, targets });
    expect(item.summary).toBe("It was edited. Every change is kept on the page.");
    expect(item.action_url).toBe("https://hub/proposal/prop_a#edits");
  });

  it("sends the digest for followed activity alone, under its own section", () => {
    const email = assembleDigestForUser({
      user: { id: "u_ann", email: "ann@example.test", created_at: "2026-01-01T00:00:00Z", last_digest_sent_at: null },
      events: [],
      hub: { hub_name: "Floyd", ui_base_url: "https://hub", postal_address: "", unsubscribe_url: "https://hub/u", manage_subscriptions_url: "https://hub/settings" },
      since: "2026-12-25T00:00:00Z",
      personal_items: buildFollowItems({ user_id: "u_ann", activity: [act()], followers, targets }),
    });
    expect(email).not.toBeNull();
    expect(email!.text).toMatch(/THINGS YOU FOLLOW/);
  });
});
