// A caption line with the searched phrase marked. The phrase is normalized
// (../transcriptText.ts: lower case, words only), so it is matched here word
// by word with any punctuation or line break between, as search matched it.

import type { ReactNode } from "react";

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function Highlighted({ text, phrase }: { text: string; phrase: string }): ReactNode {
  const words = phrase.split(" ").filter(Boolean);
  if (words.length === 0) return text;
  const re = new RegExp(words.map(escapeRegExp).join("[^\\p{L}\\p{N}]+"), "giu");
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    if (m[0].length === 0) break;
    if (at > last) out.push(text.slice(last, at));
    out.push(<mark key={at} className="meeting-transcript-mark">{m[0]}</mark>);
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
