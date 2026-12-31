// A roundup as a picture (Adam, 2026-12-31): what Facebook shows for the
// roundup's link, and a tall image an admin can post as a photo with the link
// in the text. Made from the roundup itself, so each roundup gets its own at
// whatever interval the hub runs Roundup. Public: it shows only what the
// roundup page shows (titles and what each is), never who took part.
//
// Two sizes:
//   link  1200 x 630, the shape Facebook, Mastodon and others crop a link's
//         card to: the first few lines, then "and N more on the hub".
//   post  1080 x 1350, Facebook's tall photo: up to ten lines.
//
// Drawn with satori (layout to SVG) and resvg (SVG to PNG), with the hub's own fonts (Inter and
// Source Serif 4, as static .woff, the only kind satori reads).

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { RoundupLine, RoundupSections } from "./build.js";

export type CardSize = "link" | "post";

export const CARD_SIZES: Readonly<Record<CardSize, { width: number; height: number }>> = {
  link: { width: 1200, height: 630 },
  post: { width: 1080, height: 1350 },
};

/**
 * Room for the list, in pixels, and what each piece of it takes, so a line
 * is either shown whole or counted in "and N more": nothing is cut off at
 * the bottom. Titles wrap to two lines on the tall image (cut with "…" past
 * that) and stay on one line on the link card.
 */
export const LAYOUT: Readonly<Record<CardSize, { body: number; titleChars: number; maxLines: number; row: number; perLine: number; heading: number; firstHeading: number; more: number }>> = {
  link: { body: 300, titleChars: 999, maxLines: 1, row: 56, perLine: 0, heading: 42, firstHeading: 26, more: 40 },
  post: { body: 760, titleChars: 40, maxLines: 2, row: 64, perLine: 36, heading: 52, firstHeading: 30, more: 46 },
};

export interface CardInput {
  hubName: string;
  /** The hub's address without https://, shown at the foot: "floyd.civic.social". */
  domain: string;
  /** "Dec 31, 2026": the day the roundup was made. */
  dateLabel: string;
  /** "this week", "these two weeks", "this month". */
  periodWords: string;
  sections: RoundupSections;
}

const NAVY = "#17284a";
const INK = "#1b2a44";
const MUTED = "#5b6474";
const RULE = "#e6e9ef";
const PAGE = "#eef1f5";
const FOOT = "#f3f5f8";

/** A pill's colours by what the item is; anything else is grey. */
const PILLS: Readonly<Record<string, { bg: string; fg: string }>> = {
  "Meeting summary": { bg: "#e3f3e6", fg: "#2c6b3a" },
  Conversation: { bg: "#dff0ef", fg: "#1f6461" },
  "Conversation outcome": { bg: "#dff0ef", fg: "#1f6461" },
  Proposal: { bg: "#ebe6f2", fg: "#5d4a86" },
  Project: { bg: "#e3effb", fg: "#2a5d93" },
  Vote: { bg: "#fbeedd", fg: "#8a5512" },
  "Vote results": { bg: "#fbeedd", fg: "#8a5512" },
  "Word cloud": { bg: "#fde7ef", fg: "#8f2f57" },
  Event: { bg: "#fff3d6", fg: "#7a5a07" },
  Announcement: { bg: "#e8eaf6", fg: "#3a4790" },
  Outcome: { bg: "#e8eaf6", fg: "#3a4790" },
};
const GREY_PILL = { bg: "#eceef2", fg: "#4a5263" };

export interface CardPart {
  heading: string;
  lines: RoundupLine[];
}

/** Lines a title takes, estimated from its length (Inter at the card's size). */
export function titleLines(title: string, size: CardSize): number {
  const { titleChars, maxLines } = LAYOUT[size];
  let lines = 1;
  let used = 0;
  for (const word of title.split(/\s+/).filter(Boolean)) {
    const len = word.length + (used ? 1 : 0);
    if (used && used + len > titleChars) {
      lines += 1;
      used = word.length;
    } else used += len;
  }
  return Math.min(lines, maxLines);
}

/**
 * Which lines fit, part by part in the page's order (closing soon, still
 * open, new, results), and how many are left over for "and N more". Each line is
 * shown whole or not at all, and once one doesn't fit the rest go to
 * "and N more" too, so the list keeps the page's order.
 */
export function cardParts(sections: RoundupSections, periodWords: string, size: CardSize): { parts: CardPart[]; more: number } {
  const L = LAYOUT[size];
  const all: CardPart[] = [
    { heading: "Closing soon", lines: sections.closing },
    { heading: "Still open", lines: sections.open ?? [] },
    { heading: `New ${periodWords}`, lines: sections.new },
    { heading: "Results", lines: sections.results },
  ].filter((p) => p.lines.length > 0);
  const total = all.reduce((n, p) => n + p.lines.length, 0);
  const parts: CardPart[] = [];
  let used = 0;
  let shown = 0;
  let full = false;
  for (const p of all) {
    if (full) break;
    const lines: RoundupLine[] = [];
    let heading = parts.length ? L.heading : L.firstHeading;
    for (const line of p.lines) {
      const h = heading + L.row + (titleLines(line.title, size) - 1) * L.perLine;
      const left = total - shown - 1; // lines still to place after this one
      if (used + h + (left > 0 ? L.more : 0) > L.body) {
        full = true;
        break;
      }
      used += h;
      heading = 0;
      lines.push(line);
      shown += 1;
    }
    if (lines.length) parts.push({ heading: p.heading, lines });
  }
  return { parts, more: total - shown };
}

// satori takes React-shaped elements; plain objects keep React out of the server.
type El = { type: string; props: Record<string, unknown> };
function el(type: string, style: Record<string, unknown>, children?: unknown): El {
  return { type, props: { style, children } };
}

/** The picture's element tree (exported so the tests can read what it says). */
export function cardTree(input: CardInput, size: CardSize): El {
  const { width, height } = CARD_SIZES[size];
  const link = size === "link";
  const s = link ? 0.86 : 1; // the link card is shorter: a little smaller throughout
  const px = (n: number) => Math.round(n * s);
  const { parts, more } = cardParts(input.sections, input.periodWords, size);
  const pad = link ? 28 : 40;

  const row = (line: RoundupLine, first: boolean) => {
    const pill = PILLS[line.label] ?? GREY_PILL;
    return el(
      "div",
      {
        display: "flex",
        alignItems: "center",
        gap: px(20),
        padding: `${px(14)}px 0`,
        borderTop: first ? "none" : `1px solid ${RULE}`,
      },
      [
        el(
          "div",
          {
            display: "flex",
            justifyContent: "center",
            flexShrink: 0,
            width: px(196),
            padding: `${px(6)}px ${px(12)}px`,
            borderRadius: 999,
            background: pill.bg,
            color: pill.fg,
            fontSize: px(17),
            fontWeight: 600,
          },
          line.label,
        ),
        el(
          "div",
          { display: "block", flex: 1, fontSize: px(30), fontWeight: 600, color: INK, lineHeight: 1.2, lineClamp: LAYOUT[size].maxLines },
          line.title,
        ),
      ],
    );
  };

  const body = parts.map((p, i) =>
    el("div", { display: "flex", flexDirection: "column", marginTop: i === 0 ? 0 : px(18) }, [
      el("div", { display: "flex", fontSize: px(18), fontWeight: 600, letterSpacing: 3, color: MUTED, marginBottom: px(4) }, p.heading.toUpperCase()),
      ...p.lines.map((l, j) => row(l, j === 0)),
    ]),
  );
  if (more > 0) {
    body.push(el("div", { display: "flex", marginTop: px(12), fontSize: px(24), fontWeight: 500, color: MUTED }, `and ${more} more on the hub`));
  }

  return el(
    "div",
    { display: "flex", width, height, padding: pad, background: PAGE, fontFamily: "Inter" },
    el(
      "div",
      { display: "flex", flexDirection: "column", width: width - 2 * pad, height: height - 2 * pad, borderRadius: px(28), overflow: "hidden", background: "#ffffff" },
      [
        el("div", { display: "flex", flexDirection: "column", padding: link ? "30px 52px 28px" : "56px 56px 40px", background: NAVY, color: "#ffffff" }, [
          el("div", { display: "flex", fontSize: px(20), fontWeight: 600, letterSpacing: 4, color: "#b8c4da" }, `${input.hubName.toUpperCase()} · ${input.dateLabel.toUpperCase()}`),
          el(
            "div",
            { display: "flex", marginTop: px(14), fontFamily: "Source Serif 4", fontWeight: 700, fontSize: link ? 54 : 72, lineHeight: 1.05, maxWidth: link ? 1040 : 760 },
            `What's happening ${input.periodWords}`,
          ),
          ...(link ? [] : [el("div", { display: "flex", marginTop: 16, fontSize: 26, color: "#e3e8f0" }, "See it all and have your say.")]),
        ]),
        el("div", { display: "flex", flexDirection: "column", flex: 1, padding: link ? "22px 52px 0" : "40px 56px 0", overflow: "hidden" }, body),
        el(
          "div",
          { display: "flex", alignItems: "center", justifyContent: "space-between", padding: link ? "16px 52px" : "34px 56px", background: FOOT, borderTop: `1px solid ${RULE}` },
          [
            el("div", { display: "flex", fontSize: px(34), fontWeight: 600, color: INK }, input.domain),
            el("div", { display: "flex", fontSize: px(22), color: MUTED }, "Joining takes less than a minute"),
          ],
        ),
      ],
    ),
  );
}

const require = createRequire(import.meta.url);
let fonts: Promise<Array<{ name: string; data: ArrayBuffer; weight: 400 | 500 | 600 | 700; style: "normal" }>> | null = null;

function loadFonts() {
  const one = async (name: string, file: string, weight: 400 | 500 | 600 | 700) => {
    const buf = await readFile(require.resolve(file));
    return { name, data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, weight, style: "normal" as const };
  };
  fonts ??= Promise.all([
    one("Inter", "@fontsource/inter/files/inter-latin-400-normal.woff", 400),
    one("Inter", "@fontsource/inter/files/inter-latin-500-normal.woff", 500),
    one("Inter", "@fontsource/inter/files/inter-latin-600-normal.woff", 600),
    one("Source Serif 4", "@fontsource/source-serif-4/files/source-serif-4-latin-700-normal.woff", 700),
  ]).catch((err) => {
    fonts = null;
    throw err;
  });
  return fonts;
}

let wasm: Promise<void> | null = null;

/** resvg's WebAssembly, loaded once per instance from its package. */
async function loadResvg(): Promise<typeof import("@resvg/resvg-wasm")> {
  const resvg = await import("@resvg/resvg-wasm");
  wasm ??= readFile(require.resolve("@resvg/resvg-wasm/index_bg.wasm"))
    .then((buf) => resvg.initWasm(buf))
    .catch((err) => {
      wasm = null;
      throw err;
    });
  await wasm;
  return resvg;
}

/** The picture as PNG bytes: satori lays it out as SVG, resvg draws it. */
export async function renderCard(input: CardInput, size: CardSize): Promise<Buffer> {
  const [{ default: satori }, resvg, loaded] = await Promise.all([import("satori"), loadResvg(), loadFonts()]);
  const { width, height } = CARD_SIZES[size];
  const svg = await satori(cardTree(input, size) as never, { width, height, fonts: loaded });
  const png = new resvg.Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng();
  return Buffer.from(png);
}
