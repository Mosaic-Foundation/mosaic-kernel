// A comment (or a creator's update) just posted, handed to the comment panel
// showing that process, so it appears at once from the server's answer —
// whichever form posted it (the comment form, the vote panel's comment box).
// The panel adds it to its list, or replaces the copy it already has.

import type { CommunityInput } from "./api";

const EVENT = "civic:input-added";

interface Detail {
  processId: string;
  input: CommunityInput;
}

export function announceInput(processId: string, input: CommunityInput): void {
  window.dispatchEvent(new CustomEvent<Detail>(EVENT, { detail: { processId, input } }));
}

/** Call `onInput` with each comment posted to `processId`; returns the unsubscribe. */
export function onInputAdded(processId: string, onInput: (input: CommunityInput) => void): () => void {
  const listener = (e: Event) => {
    const { detail } = e as CustomEvent<Detail>;
    if (detail?.processId === processId && detail.input) onInput(detail.input);
  };
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

// Whether this page takes comments on `processId` right now (2026-12-24,
// replies). The comment form says so while it is on the page; the comment
// panel offers Reply only then, so replies follow each type's own rule for
// when it takes comments (an open proposal, an active project) without the
// panel knowing any type.
const OPEN_EVENT = "civic:comments-open";
const openForms = new Map<string, number>();

/** The comment form is on the page for `processId`; returns the undo. */
export function markCommentsOpen(processId: string): () => void {
  openForms.set(processId, (openForms.get(processId) ?? 0) + 1);
  window.dispatchEvent(new CustomEvent(OPEN_EVENT));
  return () => {
    const n = (openForms.get(processId) ?? 1) - 1;
    if (n <= 0) openForms.delete(processId);
    else openForms.set(processId, n);
    window.dispatchEvent(new CustomEvent(OPEN_EVENT));
  };
}

export function commentsOpen(processId: string): boolean {
  return (openForms.get(processId) ?? 0) > 0;
}

/** Call `onChange` whenever a comment form comes or goes; returns the unsubscribe. */
export function onCommentsOpenChange(onChange: () => void): () => void {
  window.addEventListener(OPEN_EVENT, onChange);
  return () => window.removeEventListener(OPEN_EVENT, onChange);
}
