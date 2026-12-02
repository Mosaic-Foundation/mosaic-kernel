import type { Hub } from "../config/hub";
import { useHub } from "../config/hub";
import { spaceNow } from "../host";
import { feedFilters } from "../processes";
import { surfaceOfKey, type FeedFilterKey } from "./feedFilterState";
import "./FeedFilter.css";

/**
 * Slice 10 — filter pills above the feed.
 *
 * The pill choices: All, then each surface a type adds (its UI module's
 * `feedFilter`: Announcements, News, Meeting summaries on a Civic Hub), then
 * Activity. The kernel names none of them (kernel step 3, Nov 19). The active pill matches the type discriminator that
 * Feed.tsx::kindFromEvent already uses, so the visible cards always
 * agree with the filter selection.
 *
 * State is mirrored in the URL as `?type=<key>` so a filter view is
 * bookmarkable and shareable. Missing param = "all". `useSearchParams`
 * preserves any other query params (the auth flow uses `?token=` etc.).
 */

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

interface Props {
  active: FeedFilterKey;
  onChange: (next: FeedFilterKey) => void;
}

export default function FeedFilter({ active, onChange }: Props) {
  const hub = useHub();
  return (
    <nav className="feed-filter" aria-label="Filter feed by post type">
      <ul className="feed-filter-list">
        {feedFilterChoices(hub).map((choice) => {
          const isActive = choice.key === active;
          const cls = [
            "feed-filter-pill",
            choice.pillClass,
            isActive ? "is-active" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <li key={choice.key}>
              <button
                type="button"
                className={cls}
                onClick={() => onChange(choice.key)}
                aria-pressed={isActive}
              >
                {choice.label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
