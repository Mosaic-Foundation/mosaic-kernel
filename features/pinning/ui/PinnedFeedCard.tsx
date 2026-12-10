// The Pinned card at the top of the feed (Adam, 2026-12-09), where the right
// column isn't drawn: phones, tablets and laptops under 1280px, and the Top
// tabs and Left column layouts. The kernel draws it there (Home's feedTop
// slot); at 1280px in Three columns the right column's Pinned card has it.
//
// The same read and order as that card (urgent first), kept short: up to
// FEED_SHOWN rows, one line each (the title, and Urgent; the type and date
// are on /pinned), then "See all N pinned" to /pinned. The
// reader may fold it to one line; it stays folded until something new is
// pinned (./fold.ts). Nothing pinned, or the Pinned card switched off in the
// Right column editor: nothing drawn.

import { useState } from "react";
import { Link } from "react-router-dom";
import { Card, StatusChip } from "../../../ui/src/kit";
import NavIcon from "../../../ui/src/components/navIcons";
import { useHub } from "../../../ui/src/config/hub";
import { setting } from "../../../ui/src/config/hubConfig";
import { parseAsideCards } from "../../../src/shared/asideCards";
import { useBoard } from "./PinnedCard";
import { isFolded, readFoldedOver, writeFoldedOver } from "./fold";
import "./PinnedFeedCard.css";

/** How many rows the feed's card shows before "See all". */
export const FEED_SHOWN = 3;

/** The admin hid the Pinned card in Hub settings → Appearance → Right column. */
function hiddenByAdmin(): boolean {
  return parseAsideCards(setting("nav.aside_cards")).find((e) => e.id === "pinned")?.shown === false;
}

export default function PinnedFeedCard() {
  useHub(); // re-read on a Settings save
  const board = useBoard();
  const [foldedOver, setFoldedOver] = useState(readFoldedOver);
  const items = board?.items ?? [];
  if (items.length === 0 || hiddenByAdmin()) return null;
  const ids = items.map((a) => a.process_id);
  const urgent = items.filter((a) => a.urgent).length;

  if (isFolded(ids, foldedOver)) {
    return (
      <div className="pinned-feed pinned-feed--folded">
        <button
          type="button"
          className="pinned-feed-open"
          aria-expanded={false}
          aria-controls="pinned-feed-list"
          onClick={() => {
            writeFoldedOver(null);
            setFoldedOver(null);
          }}
        >
          <NavIcon name="pin" size={18} />
          <span className="pinned-feed-open-label">Pinned</span>
          <span className="pinned-feed-count">
            {items.length}
            {urgent > 0 && ` · ${urgent} urgent`}
          </span>
          <span className="pinned-feed-open-hint">Show</span>
        </button>
      </div>
    );
  }

  const shown = items.slice(0, FEED_SHOWN);
  return (
    <Card className="pinned-feed" role="region" aria-labelledby="pinned-feed-title">
      <div className="pinned-feed-head">
        <h2 className="pinned-feed-title" id="pinned-feed-title">
          <NavIcon name="pin" size={18} />
          Pinned
        </h2>
        <button
          type="button"
          className="pinned-feed-fold"
          aria-expanded
          aria-controls="pinned-feed-list"
          onClick={() => {
            writeFoldedOver(ids);
            setFoldedOver(ids);
          }}
        >
          Hide
        </button>
      </div>
      <ul className="pinned-feed-list" id="pinned-feed-list">
        {shown.map((a) => (
          <li key={a.process_id}>
            <Link to={a.url} className="pinned-feed-row">
              {a.urgent && <StatusChip tone="alert">Urgent</StatusChip>}
              <span className="pinned-feed-row-title">{a.title}</span>
            </Link>
          </li>
        ))}
      </ul>
      {items.length > FEED_SHOWN && (
        <Link to="/pinned" className="pinned-feed-all">
          See all {items.length} pinned
        </Link>
      )}
    </Card>
  );
}
