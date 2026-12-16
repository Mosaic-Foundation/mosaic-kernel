// The what-you-see editor's two crossings (MarkdownTextarea, Adam 2026-12-16):
// stored Markdown in, stored Markdown out. What is stored does not change, so
// the page (RichText), search, share cards, emails and the Code of Conduct
// check read every description exactly as before.
//
// In: the text becomes HTML the way the page reads it, then the editor takes
// that HTML. Going through HTML rather than the editor's own Markdown reader is
// deliberate: the editor's reader drops a whole document it can't hold (a
// table or a "#" heading emptied the field), while HTML it can't hold is
// unwrapped to its words, which is what the page does too (RichText).
//
// Out: the editor's Markdown, with three things put back to how the hub has
// always written it: a single line break is a plain newline (RichText adds the
// break), punctuation that can't start formatting isn't escaped ("3 * 4",
// "snake_case"), and no trailing blank lines.

import { Marked, type MarkedExtension } from "marked";

/** Raw HTML is never kept, as on the page (RichText's skipHtml). */
const NO_HTML: MarkedExtension = {
  renderer: {
    html: () => "",
  },
};

const parser = new Marked({ gfm: true, breaks: true }, NO_HTML);

/** A "#" heading line, which the hub never had a way to write: its words become a bold label, the hub's section. */
const HEADING = /^[ \t]{0,3}#{1,6}[ \t]+(.+?)[ \t#]*$/gm;

export function markdownToEditorHtml(text: string): string {
  if (!text || !text.trim()) return "";
  const prepared = text.replace(/\r\n?/g, "\n").replace(HEADING, "**$1**");
  return parser.parse(prepared, { async: false }) as string;
}

const WORD = /[\p{L}\p{N}]/u;
const SPACE = /\s/;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" };

/**
 * The editor writes &, < and > as HTML entities; the hub has always stored
 * the characters themselves (plain-text surfaces would show "&amp;"). A ">"
 * that starts a line stays escaped, or it would read back as a quote.
 */
function decodeEntities(line: string): string {
  return line
    .replace(/^(\s*)&gt;/, "$1\\>")
    .replace(/&(amp|lt|gt|quot|#39);/g, (_m, name: string) => ENTITIES[name]);
}

/**
 * Drop a backslash the editor put where the mark could not format anyway:
 * before * or _ with space on both sides or inside a word, before "[", and
 * before a "]" that no "(" or ":" follows (so it can't close a link).
 */
function unescapeHarmless(line: string): string {
  let out = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];
    if (ch === "\\" && next === "[") continue;
    if (ch === "\\" && next === "]" && line[i + 2] !== "(" && line[i + 2] !== ":") continue;
    if (ch === "\\" && (next === "*" || next === "_")) {
      const before = out[out.length - 1];
      const after = line[i + 2];
      const spaced = (before === undefined || SPACE.test(before)) && (after === undefined || SPACE.test(after));
      const inWord = next === "_" && before !== undefined && after !== undefined && WORD.test(before) && WORD.test(after);
      if (spaced || inWord) continue;
    }
    out += ch;
  }
  return out;
}

export function editorMarkdownToStored(markdown: string): string {
  return markdown
    .split("\n")
    .map((line) => unescapeHarmless(decodeEntities(line.replace(/ {2,}$/, ""))))
    .join("\n")
    .replace(/\s+$/, "");
}

/** What the person typed as a link address, made a full one ("example.org" → https://example.org). */
export function normalizeHref(raw: string): string {
  const url = raw.trim();
  if (!url || url === "https://" || url === "http://") return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("/") || url.startsWith("#")) return url;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url)) return `mailto:${url}`;
  return `https://${url}`;
}
