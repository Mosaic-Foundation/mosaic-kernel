// The feed's ?type= filter (split from FeedFilter.tsx, which holds the pills).

import { useSearchParams } from "react-router-dom";
import { FEED_SURFACES } from "../../../src/shared/feedActivity";

/**
 * "all", or one of the surfaces the configured types name, or "activity", or
 * one of a surface's pills when its type splits it: "<surface>.<pill>"
 * (FeedFilter.tsx, ProcessUi.feedFilter.groups).
 */
export type FeedFilterKey = "all" | (string & {});

const PARAM = "type";

/** The surface a filter key reads: the key, or the part before a split pill's dot. */
export function surfaceOfKey(key: FeedFilterKey): string {
  const dot = key.indexOf(".");
  return dot < 0 ? key : key.slice(0, dot);
}

function isFilterKey(v: string | null): v is FeedFilterKey {
  return v !== null && FEED_SURFACES.includes(surfaceOfKey(v));
}

/**
 * Public hook — read the current filter from the URL. Returns "all"
 * when the param is missing or unknown. Used by the parent (Home.tsx)
 * to tell <Feed> which surface to ask the server for.
 */
export function useFeedFilter(): {
  active: FeedFilterKey;
  setActive: (next: FeedFilterKey) => void;
} {
  const [params, setParams] = useSearchParams();
  const raw = params.get(PARAM);
  const active: FeedFilterKey = isFilterKey(raw) ? raw : "all";

  function setActive(next: FeedFilterKey) {
    const updated = new URLSearchParams(params);
    if (next === "all") {
      updated.delete(PARAM);
    } else {
      updated.set(PARAM, next);
    }
    // `replace` keeps the back button focused on cross-page navigation,
    // not a stack of filter changes.
    setParams(updated, { replace: true });
  }

  return { active, setActive };
}
