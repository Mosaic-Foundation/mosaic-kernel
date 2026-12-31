// Roundup's image (2026-12-31): each line is shown whole or counted in
// "and N more", in the page's order, and both sizes render as PNG.

import { describe, expect, it } from "vitest";
import { CARD_SIZES, cardParts, cardTree, renderCard, titleLines } from "../../features/roundup/card.js";

const L = (label: string, title: string) => ({ label, title, url: "https://hub.example/x" });
const many = (n: number, label = "Proposal") => Array.from({ length: n }, (_, i) => L(label, `Item number ${i + 1}`));

describe("which lines the image shows", () => {
  it("keeps the page's order and labels the parts", () => {
    const { parts, more } = cardParts(
      { closing: [L("Vote", "A")], open: [L("Project", "D")], new: [L("Proposal", "B")], results: [L("Outcome", "C")] },
      "this week",
      "post",
    );
    expect(parts.map((p) => p.heading)).toEqual(["Closing soon", "Still open", "New this week", "Results"]);
    expect(more).toBe(0);
  });

  it("leaves out empty parts", () => {
    const { parts } = cardParts({ closing: [], new: [L("Proposal", "B")], results: [] }, "this month", "link");
    expect(parts.map((p) => p.heading)).toEqual(["New this month"]);
  });

  it("counts what doesn't fit, and every line is either shown or counted", () => {
    for (const size of ["link", "post"] as const) {
      const sections = { closing: many(3, "Vote"), new: many(12), results: many(4, "Outcome") };
      const { parts, more } = cardParts(sections, "this week", size);
      const shown = parts.reduce((n, p) => n + p.lines.length, 0);
      expect(shown).toBeGreaterThan(2);
      expect(shown + more).toBe(19);
      expect(more).toBeGreaterThan(0);
    }
  });

  it("stops at the first line that doesn't fit, so nothing later jumps ahead of it", () => {
    const long = "A very long title that wraps onto a second line of the image, at least";
    const { parts } = cardParts({ closing: many(9), new: [L("Proposal", long), L("Proposal", "Short")], results: [] }, "this week", "post");
    const titles = parts.flatMap((p) => p.lines.map((l) => l.title));
    if (!titles.includes(long)) expect(titles).not.toContain("Short");
  });

  it("estimates two lines for a long title on the tall image and one on the link card", () => {
    const t = "Board of Supervisors regular meeting, Dec 15";
    expect(titleLines(t, "post")).toBe(2);
    expect(titleLines(t, "link")).toBe(1);
    expect(titleLines("Sidewalks in Floyd", "post")).toBe(1);
  });
});

describe("the image itself", () => {
  const input = {
    hubName: "Example Civic Hub",
    domain: "example.civic.social",
    dateLabel: "Dec 31, 2026",
    periodWords: "this week",
    sections: { closing: [L("Event", "Monster Mash")], new: many(14), results: [L("Outcome", "Library hours")] },
  };

  it("says the hub, the date and the period", () => {
    const text = JSON.stringify(cardTree(input, "post"));
    expect(text).toContain("EXAMPLE CIVIC HUB · DEC 31, 2026");
    expect(text).toContain("What's happening this week");
    expect(text).toContain("example.civic.social");
    expect(text).toMatch(/and \d+ more on the hub/);
  });

  it("renders both sizes as PNG at their sizes", async () => {
    for (const size of ["link", "post"] as const) {
      const png = await renderCard(input, size);
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect(png.readUInt32BE(16)).toBe(CARD_SIZES[size].width);
      expect(png.readUInt32BE(20)).toBe(CARD_SIZES[size].height);
    }
  }, 30_000);
});

describe("tidy titles", () => {
  it("drops the kind's own word and writes a bare date out", async () => {
    const { tidyTitle } = await import("../../features/roundup/build.js");
    expect(tidyTitle("Meeting summary: 2026-12-03", "Meeting summary")).toBe("Meeting on Dec 3, 2026");
    expect(tidyTitle("Board of Supervisors, Dec 15", "Meeting summary")).toBe("Board of Supervisors, Dec 15");
    expect(tidyTitle("Vote: Library hours", "Vote")).toBe("Library hours");
    expect(tidyTitle("Sidewalks in Floyd", "Conversation")).toBe("Sidewalks in Floyd");
  });
});
