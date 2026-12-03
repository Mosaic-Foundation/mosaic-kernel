// Hub settings → Mode: the choice in progress (ModeSection.tsx). In memory,
// not storage: a refresh forgets it and shows the hub's real mode (Adam,
// 2026-12-03); moving between admin sections keeps it.

/** The choice in progress, kept across a trip to another section. */
export interface ModeDraft {
  from: string;
  pending: string;
  accepted: string[];
  removeSample: boolean | null;
  tellWaitlist: boolean;
}

// In memory, not storage: it lives as long as the page does, so it survives
// moving between admin sections (the app does not reload) and is gone after a
// refresh or a new tab.
let draftInMemory: ModeDraft | null = null;

export function readDraft(): ModeDraft | null {
  return draftInMemory;
}

export function writeDraft(draft: ModeDraft | null): void {
  draftInMemory = draft;
}

/** What a refresh does to the page's memory; for tests. */
export function forgetModeDraft(): void {
  draftInMemory = null;
}
