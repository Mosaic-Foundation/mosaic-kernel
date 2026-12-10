// /pinned (Adam, 2026-12-09): everything pinned now, urgent first, for
// everyone. The feed's Pinned card links here ("See all N pinned") when it
// has more than it shows. The same read as the cards (GET /pins), drawn as
// the right column's card draws it.

import { Link } from "react-router-dom";
import { Card, EmptyState, Page, PageHead, StatusChip } from "../../../ui/src/kit";
import { localShortDate } from "../../../ui/src/utils/dates";
import { useBoard } from "./PinnedCard";

export default function PinnedPage() {
  const board = useBoard();
  const items = board?.items ?? [];
  return (
    <Page>
      <PageHead title="Pinned" lede="What this hub has pinned, urgent first." />
      {board && items.length === 0 && <EmptyState>Nothing is pinned right now.</EmptyState>}
      {items.length > 0 && (
        <Card className="aside-card">
          <ul className="aside-rows aside-rows--plain">
            {items.map((a) => (
              <li key={a.process_id}>
                <Link to={a.url} className="aside-row aside-row--plain">
                  <span className="aside-row-text">
                    <span className="aside-row-title">{a.title}</span>
                    <span className="aside-row-meta">
                      {a.urgent && <StatusChip tone="alert">Urgent</StatusChip>}
                      <span>{a.type_label}</span>
                      <span aria-hidden="true">·</span>
                      {localShortDate(a.published_at)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Page>
  );
}
