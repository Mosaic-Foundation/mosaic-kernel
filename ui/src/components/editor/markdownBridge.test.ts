import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { editorMarkdownToStored, markdownToEditorHtml } from "./markdownBridge";

// The editor as RichEditor builds it, without React: text in, text out.
function roundTrip(text: string): string {
  const editor = new Editor({
    extensions: [
      StarterKit.configure({ heading: false, code: false, codeBlock: false, horizontalRule: false, underline: false, trailingNode: false }),
      Markdown,
    ],
    content: markdownToEditorHtml(text),
  });
  const out = editorMarkdownToStored(editor.getMarkdown());
  editor.destroy();
  return out;
}

describe("the editor keeps the hub's Markdown as it was written", () => {
  it.each([
    ["plain text", "Two benches by the library door."],
    ["single line breaks", "First line\nsecond line\n\nNew paragraph"],
    ["bold and italic", "Some *italic* and **bold** words."],
    ["a link", "See [the plan](https://example.org/plan) first."],
    ["a section label and lists", "**What we need right now**\n\n- benches\n- shade\n\n1. first\n2. second"],
    ["a quote", "> quoted words"],
    ["strikethrough", "~~gone~~ now"],
    ["stars and underscores that aren't formatting", "3 * 4 = 12 and snake_case_name"],
    ["square brackets", "Two benches. [coc-flag] and [maybe]"],
    ["ampersands, quotes and comparisons", "Parks & Rec said \"yes\", Tom's 5 > 3"],
  ])("%s", (_name, text) => {
    expect(roundTrip(text)).toBe(text);
  });

  it("tidies other list marks to the toolbar's", () => {
    expect(roundTrip("* one\n* two")).toBe("- one\n- two");
  });

  it("keeps the words of things the hub never had: a heading becomes a bold label, a table its text", () => {
    expect(roundTrip("# Our plan\n\nText")).toBe("**Our plan**\n\nText");
    expect(roundTrip("| a | b |\n|---|---|\n| 1 | 2 |")).toContain("1");
  });

  it("never keeps raw HTML", () => {
    expect(markdownToEditorHtml("hi <img src=x onerror=alert(1)> there")).not.toContain("<img");
    expect(markdownToEditorHtml("<script>alert(1)</script>")).not.toContain("<script");
  });

  it("is empty for nothing", () => {
    expect(markdownToEditorHtml("")).toBe("");
    expect(markdownToEditorHtml("   ")).toBe("");
  });
});

describe("editorMarkdownToStored", () => {
  it("turns hard breaks back into plain newlines and drops trailing blank lines", () => {
    expect(editorMarkdownToStored("a  \nb\n\n")).toBe("a\nb");
  });

  it("keeps escapes that matter", () => {
    expect(editorMarkdownToStored("\\*not italic\\*")).toBe("\\*not italic\\*");
    expect(editorMarkdownToStored("1\\. not a list")).toBe("1\\. not a list");
  });

  it("writes &, < and > as characters, keeping a quote mark escaped at the start of a line", () => {
    expect(editorMarkdownToStored("A &amp; B &lt;3\n&gt; not a quote")).toBe("A & B <3\n\\> not a quote");
  });

  it("keeps a typed [text](url) from becoming a link", () => {
    expect(editorMarkdownToStored("\\[a\\](b)")).toBe("[a\\](b)");
  });

  it("drops escapes that don't", () => {
    expect(editorMarkdownToStored("3 \\* 4 and snake\\_case")).toBe("3 * 4 and snake_case");
  });
});
