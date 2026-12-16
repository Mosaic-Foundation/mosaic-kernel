// What a paste brings into the description box (Adam, 2026-12-16). The editor
// keeps only what the hub can hold: bold, italic, lists, links, quotes and
// line breaks. Fonts, colours, sizes and pictures from Word or Google Docs
// never make it in, because the editor has no place for them. Two things are
// worth more than dropping:
//  - a heading becomes a bold label on its own line, the hub's section;
//  - a table's rows become lines, its cells joined by " · ", so the words
//    don't run together.
// Plain text that is written in Markdown (from a notes app, or copied out of
// another description) is read as Markdown, as the textarea showed it.

import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { markdownToEditorHtml } from "./markdownBridge";

export function cleanPastedHtml(html: string): string {
  if (typeof DOMParser === "undefined") return html;
  // An inert document: nothing in it runs or loads.
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const h of Array.from(doc.body.querySelectorAll("h1, h2, h3, h4, h5, h6"))) {
    const p = doc.createElement("p");
    const strong = doc.createElement("strong");
    strong.textContent = h.textContent ?? "";
    p.appendChild(strong);
    h.replaceWith(p);
  }
  for (const table of Array.from(doc.body.querySelectorAll("table"))) {
    const lines = Array.from(table.querySelectorAll("tr"))
      .map((tr) =>
        Array.from(tr.querySelectorAll("th, td"))
          .map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim())
          .filter(Boolean)
          .join(" · "),
      )
      .filter(Boolean);
    const p = doc.createElement("p");
    lines.forEach((line, i) => {
      if (i) p.appendChild(doc.createElement("br"));
      p.appendChild(doc.createTextNode(line));
    });
    table.replaceWith(p);
  }
  return doc.body.innerHTML;
}

/** Plain text that uses the hub's marks: bold, italic, a list line, a link. */
const LOOKS_LIKE_MARKDOWN = /\*\*[^*\n]+\*\*|(^|\s)\*[^*\s][^*\n]*\*|^\s*(?:[-*+]|\d+[.)])\s+\S|\[[^\]\n]+\]\([^)\s]+\)/m;

export function looksLikeMarkdown(text: string): boolean {
  return LOOKS_LIKE_MARKDOWN.test(text);
}

export const PasteRules = Extension.create({
  name: "hubPaste",
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        props: {
          transformPastedHTML: cleanPastedHtml,
          handlePaste: (_view, event) => {
            const data = event.clipboardData;
            if (!data || data.getData("text/html")) return false;
            const text = data.getData("text/plain");
            if (!text || !looksLikeMarkdown(text)) return false;
            return editor.commands.insertContent(markdownToEditorHtml(text));
          },
        },
      }),
    ];
  },
});
