// The share buttons in the "your submission is now live" email (2026-12-10).
import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/utils/email.js", () => ({ sendEmail: vi.fn(), unsentReason: () => "" }));

const { shareButtonsHtml } = await import("../../src/modules/civic.review/email.js");

describe("shareButtonsHtml", () => {
  const url = "https://floyd.civic.social/proposal/p_1";

  it("opens the page with share=1, and offers Facebook and email with the plain link", () => {
    const html = shareButtonsHtml(url, "Fix the park");
    expect(html).toContain('href="https://floyd.civic.social/proposal/p_1?share=1"');
    expect(html).toContain(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`);
    expect(html).toContain(`mailto:?subject=Fix%20the%20park&amp;body=Fix%20the%20park%0A${encodeURIComponent(url)}`);
    expect(html).toContain(">Share it<");
  });

  it("adds share=1 after a query string that is already there", () => {
    expect(shareButtonsHtml(`${url}?x=1`, "t")).toContain("p_1?x=1&amp;share=1");
  });

  it("cannot be broken out of by a title", () => {
    const html = shareButtonsHtml(url, '"><script>alert(1)</script>');
    expect(html).not.toContain("<script>");
  });
});
