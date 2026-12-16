import { describe, expect, it } from "vitest";
import { cleanPastedHtml, looksLikeMarkdown } from "./paste";

describe("pasting from Word or Google Docs", () => {
  it("turns a heading into a bold label", () => {
    expect(cleanPastedHtml("<h2>Our plan</h2><p>Text</p>")).toBe("<p><strong>Our plan</strong></p><p>Text</p>");
  });

  it("turns a table into lines of its cells", () => {
    const html = "<table><tr><th>Day</th><th>Time</th></tr><tr><td>Monday</td><td> 6 pm </td></tr></table>";
    expect(cleanPastedHtml(html)).toBe("<p>Day · Time<br>Monday · 6 pm</p>");
  });

  it("leaves everything else to the editor, which keeps only what the hub can hold", () => {
    expect(cleanPastedHtml('<p><span style="color:red">red</span> <b>bold</b></p>')).toBe(
      '<p><span style="color:red">red</span> <b>bold</b></p>',
    );
  });
});

describe("pasting plain text written in Markdown", () => {
  it.each(["**bold** words", "- a list line", "1. first", "see [plan](https://x.org)", "an *italic* word"])(
    "reads %s as Markdown",
    (text) => expect(looksLikeMarkdown(text)).toBe(true),
  );
  it.each(["plain words", "5 * 3 = 15", "snake_case", "a - b"])("leaves %s as text", (text) =>
    expect(looksLikeMarkdown(text)).toBe(false),
  );
});
