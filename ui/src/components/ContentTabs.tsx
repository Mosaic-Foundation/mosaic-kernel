// The two views of a hub's items for an admin: All content (not archived) and
// Archived. Shown at the top of both pages so each is one click from the other
// (Adam, 2026-12-02: he archived from All content and could not find where
// the items went).

import { Link } from "react-router-dom";

export default function ContentTabs({ current }: { current: "content" | "archived" }) {
  const tabs = [
    { id: "content", label: "All content", to: "/admin/content" },
    { id: "archived", label: "Archived", to: "/admin/archived" },
  ] as const;
  return (
    <nav className="kit-chips admin-content-tabs" aria-label="Content views">
      {tabs.map((t) => (
        <Link
          key={t.id}
          to={t.to}
          className={`kit-chip${current === t.id ? " is-active is-on" : ""}`}
          aria-current={current === t.id ? "page" : undefined}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
