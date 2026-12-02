import { useHub } from "../config/hub";
import { feedFilterChoices, type FeedFilterKey } from "./feedFilterState";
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
