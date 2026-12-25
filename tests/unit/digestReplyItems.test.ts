import { describe, it, expect } from "vitest";
import { assembleDigestForUser, buildReplyItems, REPLY_KIND, type ReplyInWindow } from "../../features/digest/service.js";

const targets = { prop_a: { title: "Skate park at the city park", href: "https://hub/proposal/prop_a" } };
const reply = (over: Partial<ReplyInWindow> = {}): ReplyInWindow => ({
  id: "input_r1",
  actor: "u_bea",
  parent_author_id: "u_ann",
  target_id: "prop_a",
  author_label: "Bea Smith",
  body_preview: "Good point, the north corner floods.",
  timestamp: "2026-12-26T10:00:00Z",
  ...over,
});
const hub = {
  hub_name: "Floyd",
  ui_base_url: "https://hub",
  postal_address: "",
  unsubscribe_url: "https://hub/unsub",
  manage_subscriptions_url: "https://hub/settings",
};

describe("digest: 'Replies to you' (2026-12-24)", () => {
  it("gives the comment's author one row per item, quoting the latest reply", () => {
    const items = buildReplyItems({
      user_id: "u_ann",
      replies: [reply(), reply({ id: "input_r2", actor: "u_cal", author_label: "Cal", body_preview: "Agreed.", timestamp: "2026-12-26T12:00:00Z" })],
      targets,
    });
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe(REPLY_KIND);
    expect(items[0].title).toBe("Skate park at the city park");
    expect(items[0].pill_label).toBe("2 replies to you");
    expect(items[0].summary).toMatch(/Latest from Cal: \u201cAgreed\.\u201d/);
    expect(items[0].action_url).toBe("https://hub/proposal/prop_a");
  });

  it("says nothing to anyone else, nor for your own replies, nor for an item it can't link", () => {
    expect(buildReplyItems({ user_id: "u_bea", replies: [reply()], targets })).toEqual([]);
    expect(buildReplyItems({ user_id: "u_ann", replies: [reply({ actor: "u_ann" })], targets })).toEqual([]);
    expect(buildReplyItems({ user_id: "u_ann", replies: [reply({ target_id: "prop_gone" })], targets })).toEqual([]);
  });

  it("sends the digest for a reply alone, with nothing else new, under its own first section", () => {
    const email = assembleDigestForUser({
      user: { id: "u_ann", email: "ann@example.test", created_at: "2026-01-01T00:00:00Z", last_digest_sent_at: null },
      events: [],
      hub,
      since: "2026-12-25T00:00:00Z",
      personal_items: buildReplyItems({ user_id: "u_ann", replies: [reply()], targets }),
    });
    expect(email).not.toBeNull();
    expect(email!.html).toMatch(/Replies to you/);
    expect(email!.text).toMatch(/REPLIES TO YOU/);
    expect(email!.text).toMatch(/Bea Smith replied to your comment/);
  });
});
