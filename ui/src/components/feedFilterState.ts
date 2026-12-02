// The feed's ?type= filter (split from FeedFilter.tsx, which holds the pills).

import { useSearchParams } from "react-router-dom";
import { FEED_SURFACES } from "../../../src/shared/feedActivity";
import type { Hub } from "../config/hub";
import { spaceNow } from "../host";
import { feedFilters } from "../processes";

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

// The pill choices and what each asks the server for (split from FeedFilter.tsx,
// which holds only the component, so fast refresh keeps working).

export interface FeedFilterChoice {
  key: FeedFilterKey;
  label: string;
  /** Pill modifier for color tokens — see Feed.css for the matching classes. */
  pillClass: string;
  /** One of a split surface's pills: the card groups it shows (Activity.group). */
  groups?: readonly string[];
}

/** A split pill's part of its key: its label, lowercased, words joined by hyphens. */
function pillSlug(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "pill";
}

// A function, not a constant: the labels read the hub's settings, which
// arrive after this module loads. A constant built here said "Board" on
// every hub (2026-10-06).
// Hidden when the hub switched the type's plugin off, or while it needs
// setup and has nothing to show (config/plugins.tsx).
// A type that splits its surface (feedFilter.groups, two or more) shows one
// pill per group instead, keyed "<surface>.<label slug>".
export function feedFilterChoices(hub: Hub): FeedFilterChoice[] {
  const space = spaceNow();
  return [
    { key: "all", label: "All", pillClass: "feed-filter-pill--all" },
    ...feedFilters()
      .filter((f) => hub.plugins.shown(f.plugin as never))
      .flatMap((f): FeedFilterChoice[] => {
        const pillClass = `feed-filter-pill--${f.pillClass}`;
        const split = f.groups?.(space) ?? [];
        if (split.length < 2) return [{ key: f.surface, label: f.label(space), pillClass }];
        const keys = new Set<string>();
        return split.map((g) => {
          let key = `${f.surface}.${pillSlug(g.label)}`;
          for (let n = 2; keys.has(key); n++) key = `${f.surface}.${pillSlug(g.label)}-${n}`;
          keys.add(key);
          return { key, label: g.label, pillClass, groups: g.groups };
        });
      }),
    { key: "activity", label: "Activity", pillClass: "feed-filter-pill--activity" },
  ];
}

/**
 * What the feed asks the server for under a filter key: its surface, and for
 * a split surface's pill its groups. A pill that no longer exists (its label
 * changed since the link was made) shows its whole surface.
 */
export function feedFilterRequest(hub: Hub, key: FeedFilterKey): { surface?: string; groups?: readonly string[] } {
  if (key === "all") return {};
  const choice = feedFilterChoices(hub).find((c) => c.key === key);
  return { surface: surfaceOfKey(key), ...(choice?.groups ? { groups: choice.groups } : {}) };
}
