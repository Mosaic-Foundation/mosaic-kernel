// The All content page's filters and batching (pages/AdminContent.tsx), kept
// apart so the page file exports only its component.

import type { ContentItem } from "../services/api";

export type SampleFilter = "all" | "sample" | "real";

/** The items a set of filters shows. */
export function filterContent(
  items: ContentItem[],
  f: { type: string; status: string; sample: SampleFilter; waiting: boolean; query: string },
): ContentItem[] {
  const q = f.query.trim().toLowerCase();
  return items.filter((i) => {
    if (f.type !== "all" && i.type !== f.type) return false;
    if (f.status !== "all" && i.status !== f.status) return false;
    if (f.sample === "sample" && !i.is_sample) return false;
    if (f.sample === "real" && i.is_sample) return false;
    if (f.waiting && !i.waiting_for_admin) return false;
    if (q && !i.title.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Split ids into batches the server takes in one request. */
export function batches<T>(ids: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += Math.max(1, size)) out.push(ids.slice(i, i + Math.max(1, size)));
  return out;
}
