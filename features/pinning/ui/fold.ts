// The Pinned card at the top of the feed folds to one line (Adam, 2026-12-09):
// a reader who has seen the pins folds it, and it stays folded on the next
// visit until something new is pinned. What was pinned when it was folded is
// kept in this browser (each space has its own address, so its own storage).
// A pin taken down doesn't unfold it; a new one does. Pure but for the two
// storage calls, so the rule is tested without a browser.

const KEY = "civic:pinned-folded";

/** Folded: the reader folded it over every item pinned now. */
export function isFolded(pinned: readonly string[], foldedOver: readonly string[] | null): boolean {
  if (!foldedOver || pinned.length === 0) return false;
  return pinned.every((id) => foldedOver.includes(id));
}

/** The ids the reader folded the card over, or null (never folded, or opened again). */
export function readFoldedOver(): string[] | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : null;
  } catch {
    return null;
  }
}

/** Fold over these ids, or (null) open it again. */
export function writeFoldedOver(ids: readonly string[] | null): void {
  try {
    if (ids) localStorage.setItem(KEY, JSON.stringify(ids));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: it folds for this visit only.
  }
}
