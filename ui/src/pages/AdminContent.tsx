// Admin-only All content view (Adam, 2026-12-02: clear the samples and old
// test and demo items before going live, and the briefs and meeting summaries
// waiting in the admin queue).
//
// Every item on the hub that is not archived, any type, filtered by type,
// status, sample and title, with Select all and Archive. Archiving goes
// through the same archive as one at a time (GET/POST /admin/content,
// services/contentCleanup.ts): nothing is deleted, the Archived page restores
// it, and an item's brief is archived with it. Large selections go to the
// server in batches.

import { useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../hooks/useApi";
import { useAuth } from "../context/authState";
import { adminArchiveMany, adminListContent, notifyItemsChanged } from "../services/api";
import { typeColorSlug, typeName } from "../processes/display";
import { localShortDate } from "../utils/dates";
import SampleBadge from "../components/SampleBadge";
import { AdminStickyBar } from "../components/AdminSticky";
import { batches, filterContent, type SampleFilter } from "./adminContentFilters";
import ContentTabs from "../components/ContentTabs";
import "./AdminContent.css";

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  proposed: "Gathering support",
  threshold_met: "Ready to open",
  active: "Open",
  closed: "Closed",
  finalized: "Finished",
  pending_review: "Waiting for review",
};

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

const DEFAULT_REASON = "Cleanup before launch";

export default function AdminContent() {
  const { isAdmin, loading: authLoading } = useAuth();
  const { data, loading, error: loadError, setData } = useApi(
    !authLoading && isAdmin ? "admin/content" : null,
    () => adminListContent(),
  );
  const items = useMemo(() => data?.items ?? [], [data]);
  const orphanIds = data?.orphan_briefs ?? [];
  const batchMax = data?.batch_max ?? 50;

  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [sample, setSample] = useState<SampleFilter>("all");
  const [waiting, setWaiting] = useState(false);
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState(DEFAULT_REASON);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(
    () => filterContent(items, { type, status, sample, waiting, query }),
    [items, type, status, sample, waiting, query],
  );
  // Only what the filters show can be archived, so a hidden tick never goes with it.
  const selected = filtered.filter((i) => checked.has(i.id));
  const allShownTicked = filtered.length > 0 && selected.length === filtered.length;
  const busy = progress !== null;

  const typeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of items) counts.set(i.type, (counts.get(i.type) ?? 0) + 1);
    return [...counts].sort((a, b) => typeName(a[0]).localeCompare(typeName(b[0])));
  }, [items]);
  const statuses = useMemo(() => [...new Set(items.map((i) => i.status))].sort(), [items]);
  const briefsAlong = selected.filter((i) => i.brief_id && !checked.has(i.brief_id)).length;

  function toggle(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllShown() {
    setChecked((prev) => {
      const next = new Set(prev);
      if (allShownTicked) for (const i of filtered) next.delete(i.id);
      else for (const i of filtered) next.add(i.id);
      return next;
    });
  }

  function showOrphans() {
    setType("civic.brief");
    setStatus("all");
    setSample("all");
    setWaiting(false);
    setQuery("");
    setChecked(new Set(orphanIds));
    setNotice(null);
  }

  async function archiveSelected() {
    const ids = selected.map((i) => i.id);
    if (ids.length === 0) return;
    setError(null);
    setNotice(null);
    setProgress({ done: 0, total: ids.length });
    const gone = new Set<string>();
    let archived = 0;
    let briefs = 0;
    const failed: string[] = [];
    try {
      for (const batch of batches(ids, batchMax)) {
        const r = await adminArchiveMany(batch, reason);
        archived += r.archived.length;
        briefs += r.briefs.length;
        for (const id of [...r.archived, ...r.briefs]) gone.add(id);
        for (const f of r.failed) failed.push(`${items.find((i) => i.id === f.id)?.title ?? f.id}: ${f.error}`);
        setProgress((p) => p && { ...p, done: p.done + batch.length });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Archive failed");
    } finally {
      setData((prev) =>
        prev && {
          ...prev,
          items: prev.items.filter((i) => !gone.has(i.id)),
          count: prev.items.filter((i) => !gone.has(i.id)).length,
          orphan_briefs: prev.orphan_briefs.filter((id) => !gone.has(id)),
        },
      );
      setChecked((prev) => new Set([...prev].filter((id) => !gone.has(id))));
      setProgress(null);
      setConfirming(false);
      if (gone.size > 0) notifyItemsChanged();
      if (archived > 0 || briefs > 0) {
        setNotice(
          `Archived ${archived} ${archived === 1 ? "item" : "items"}` +
            (briefs > 0 ? ` and ${briefs} ${briefs === 1 ? "brief" : "briefs"} that went with them` : "") +
            ". You can restore any of them from Archived.",
        );
      }
      if (failed.length > 0) setError(`Some items were not archived. ${failed.join(" · ")}`);
    }
  }

  if (authLoading || loading) {
    return (
      <div className="page admin-page">
        <p>Loading…</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="page admin-page">
        <p>Admin access required.</p>
      </div>
    );
  }

  return (
    <div className="page admin-page admin-content-page">
      <h1 className="kit-page-title">All content</h1>
      <ContentTabs current="content" />
      <p className="admin-page-description kit-page-lede">
        Every item on your hub that isn't archived. Filter the list, tick what you want gone, and archive it in one go.
        Archived items leave every public list, the feed, Events, Outcomes and the digest. Nothing is deleted: you can
        restore anything from <Link to="/admin/archived">Archived</Link>, next to All content in the Review menu. When you archive a vote, proposal,
        conversation or project, its brief is archived with it.
      </p>

      {(error ?? loadError?.message) && <p className="form-error">{error ?? loadError?.message}</p>}
      {notice && <p className="admin-content-notice">{notice}</p>}

      {orphanIds.length > 0 && (
        <p className="admin-content-orphans">
          {orphanIds.length === 1
            ? "1 brief still shows results for an item that is already archived."
            : `${orphanIds.length} briefs still show results for items that are already archived.`}{" "}
          <button type="button" className="btn-secondary btn-sm" onClick={showOrphans} disabled={busy}>
            Select {orphanIds.length === 1 ? "it" : "them"}
          </button>
        </p>
      )}

      <AdminStickyBar label="Filter and archive content">
        <div className="admin-content-filters">
          <label>
            <span>Type</span>
            <select value={type} onChange={(e) => setType(e.target.value)} disabled={busy}>
              <option value="all">All types ({items.length})</option>
              {typeCounts.map(([t, n]) => (
                <option key={t} value={t}>
                  {typeName(t)} ({n})
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)} disabled={busy}>
              <option value="all">Any status</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {statusLabel(s)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Sample</span>
            <select value={sample} onChange={(e) => setSample(e.target.value as SampleFilter)} disabled={busy}>
              <option value="all">Sample and real</option>
              <option value="sample">Sample only</option>
              <option value="real">Not sample</option>
            </select>
          </label>
          <label>
            <span>Title</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search titles" disabled={busy} />
          </label>
          <label className="admin-content-check">
            <input type="checkbox" checked={waiting} onChange={(e) => setWaiting(e.target.checked)} disabled={busy} />
            Waiting for admin review
          </label>
        </div>

        {filtered.length > 0 && (
          <div className="admin-content-batch">
            <label className="admin-content-check">
              <input type="checkbox" checked={allShownTicked} onChange={toggleAllShown} disabled={busy} />
              Select all shown ({filtered.length})
            </label>
            {selected.length > 0 && !confirming && (
              <button type="button" className="btn-danger btn-sm" onClick={() => setConfirming(true)} disabled={busy}>
                Archive selected ({selected.length})
              </button>
            )}
          </div>
        )}
        {confirming && selected.length > 0 && (
          <div className="admin-content-confirm">
            <p>
              Archive {selected.length} {selected.length === 1 ? "item" : "items"}
              {briefsAlong > 0 ? ` and ${briefsAlong} ${briefsAlong === 1 ? "brief" : "briefs"} that go with them` : ""}?
              People who made something still open get an email saying it was archived, with this reason. Your own
              items and samples send no email.
            </p>
            <label>
              <span>Reason (kept in the moderation log)</span>
              <input type="text" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} disabled={busy} />
            </label>
            <div className="admin-content-confirm-actions">
              <button
                type="button"
                className="btn-danger btn-sm"
                onClick={archiveSelected}
                disabled={busy || reason.trim().length === 0}
              >
                {progress ? `Archiving ${progress.done} of ${progress.total}…` : "Yes, archive"}
              </button>
              <button type="button" className="btn-secondary btn-sm" onClick={() => setConfirming(false)} disabled={busy}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </AdminStickyBar>

      {items.length === 0 ? (
        <p className="admin-empty">Nothing to show. Everything on this hub is archived.</p>
      ) : filtered.length === 0 ? (
        <p className="admin-empty">Nothing matches these filters.</p>
      ) : (
        <div className="kit-table-wrap">
          <table className="admin-content-table kit-table">
            <thead>
              <tr>
                <th scope="col" className="admin-content-tick-col">
                  <span className="visually-hidden">Select</span>
                </th>
                <th scope="col">Item</th>
                <th scope="col">Type</th>
                <th scope="col">Status</th>
                <th scope="col">Made by</th>
                <th scope="col">Created</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item.id} className={checked.has(item.id) ? "is-selected" : undefined}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${item.title}`}
                      checked={checked.has(item.id)}
                      onChange={() => toggle(item.id)}
                      disabled={busy}
                    />
                  </td>
                  <td>
                    <Link to={item.path}>{item.title}</Link>
                    {item.is_sample && <SampleBadge />}
                    {item.waiting_for_admin && <span className="admin-content-waiting">Waiting for review</span>}
                  </td>
                  <td>
                    <span className="kit-dot" style={{ "--dot": `var(--type-${typeColorSlug(item.type)}-fg)` } as CSSProperties} />
                    {typeName(item.type)}
                  </td>
                  <td>{statusLabel(item.status)}</td>
                  <td>{item.creator_name ?? "—"}</td>
                  <td>{localShortDate(item.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
