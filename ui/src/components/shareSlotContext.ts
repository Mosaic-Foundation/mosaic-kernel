// The share slot's context and the hook ShareButton uses to take it
// (shareSlot.tsx says why). Apart from the components so fast refresh keeps
// working.

import { createContext, useContext, useLayoutEffect } from "react";

export interface ShareSlot {
  /** A page's own ShareButton took the slot; returns its release. */
  claim(): () => void;
}

export const ShareSlotContext = createContext<ShareSlot | null>(null);

/**
 * For ShareButton: on a type's detail page, say the page drew its own share
 * row, so the framework doesn't draw a second. A layout effect, so the
 * framework's row is gone before the page's first paint with its own.
 */
export function useClaimShareSlot(): void {
  const slot = useContext(ShareSlotContext);
  useLayoutEffect(() => slot?.claim(), [slot]);
}
