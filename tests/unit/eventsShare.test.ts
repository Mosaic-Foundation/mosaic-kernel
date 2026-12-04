/**
 * An event's link preview (Events 0.4.5): when and where ahead of its words,
 * and its own picture, through the hub's one share seam (services/shareMeta.ts).
 */
import { describe, it, expect } from "vitest";
import { shareLine } from "../../packages/civic.event/event.js";
import { buildShareMeta } from "../../src/services/shareMeta.js";
import type { Process } from "../../src/models/process.js";

const PIC = "https://x.supabase.co/storage/v1/object/public/post-images/hub/types/civic.event/2030/06/a.jpg";

function event(state: Record<string, unknown>, description = "Bring a dish."): Process {
  return {
    id: "proc_1",
    definition: { type: "civic.event", version: "0.4.5" },
    title: "Neighbours' evening",
    description,
    status: "active",
    hubId: "hub",
    jurisdiction: "local",
    createdBy: "user_1",
    createdAt: "2030-05-01T00:00:00Z",
    updatedAt: "2030-05-01T00:00:00Z",
    state: {
      start_time: "2030-06-01T22:00:00.000Z",
      end_time: "2030-06-01T23:00:00.000Z",
      location: { type: "Place", name: "Library", address: { type: "PostalAddress", streetAddress: "1 Example Street" } },
      time_zone: "America/New_York",
      cancelled: null,
      ...state,
    },
  } as unknown as Process;
}

describe("shareLine", () => {
  const base = { start_time: "2030-06-01T22:00:00.000Z", cancelled: null } as const;

  it("is the day, time and zone, then the place by its name", () => {
    expect(shareLine({ ...base, location: { type: "Place", name: "Library" } }, "America/New_York")).toBe(
      "Sat, Jun 1, 6:00 PM EDT · Library",
    );
  });

  it("says Online for an online event, and Cancelled first for a cancelled one", () => {
    expect(shareLine({ ...base, location: { type: "Link", name: "Online", href: "https://x" } }, "UTC")).toBe(
      "Sat, Jun 1, 10:00 PM UTC · Online",
    );
    expect(
      shareLine({ ...base, cancelled: { at: "x", reason: "" }, location: { type: "Place", name: "Library" } }, "UTC"),
    ).toBe("Cancelled: Sat, Jun 1, 10:00 PM UTC · Library");
  });
});

describe("an event's link preview", () => {
  it("leads with when and where, then its words, with its own picture", () => {
    const meta = buildShareMeta("/events/proc_1", event({ image: { url: PIC, alt: "" } }));
    expect(meta?.title).toBe("Neighbours' evening");
    expect(meta?.description).toBe("Sat, Jun 1, 6:00 PM EDT · Library — Bring a dish.");
    expect(meta?.image).toBe(PIC);
  });

  it("is when and where alone for an event with no words, and no picture of its own when it has none", () => {
    const meta = buildShareMeta("/events/proc_1", event({}, ""));
    expect(meta?.description).toBe("Sat, Jun 1, 6:00 PM EDT · Library");
    expect(meta?.image).toBeNull();
  });
});
