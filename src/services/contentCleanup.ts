// The admin's All content list and bulk archive (Adam, 2026-12-02: clear the
// samples and old test and demo items before Floyd goes live on Dec 11, and
// the backlog of briefs and meeting summaries waiting in the admin queue).
//
// One list of every item on the hub that is not archived, whatever its type,
// with enough to filter by type, status and sample. Archiving many at once
// goes through archiveProcess one by one, so each keeps everything a single
// archive does: the moderation log, a public removal when it was published,
// the creator's notice when it was still running, the handler's own hooks
// (an event leaves the calendar). Nothing is deleted; the Archived page
// restores any of it.
//
// A brief follows its source: archiving a vote, proposal, conversation or
// project archives its brief too, so an archived vote's results do not stay
// on Outcomes. Briefs whose source was archived before this existed are
// listed as `orphan_briefs` so the page can offer them in one click.

import { ValidationError } from "../errors/index.js";
import { archiveProcess, ARCHIVE_REASON_MAX } from "./processService.js";
import { contentRows, type ContentRow } from "./processRows.js";
import { processDetailPath } from "../processes/registry.js";
import { resolveCreators } from "./creatorDisplay.js";

const BRIEF_TYPE = "civic.brief";
const MEETING_SUMMARY_TYPE = "civic.meeting_summary";

/** At most this many ids in one archive request; the page sends larger selections in batches. */
export const BULK_ARCHIVE_MAX = 50;

export interface ContentItem {
  id: string;
  type: string;
  title: string;
  status: string;
  /** Seeded sample content (shows the Sample badge), or a visitor's demo item. */
  is_sample: boolean;
  created_at: string;
  creator_name: string | null;
  path: string;
  /** Waiting in an admin queue: a brief or meeting summary not yet approved. */
  waiting_for_admin: boolean;
  /** The brief made from this item, when it has one that is not archived: archived along with it. */
  brief_id: string | null;
  /** A brief's source item, when this is a brief. */
  source_id: string | null;
}

export interface ContentList {
  items: ContentItem[];
  /** Briefs still showing whose source item is archived or gone: archive them to tidy up. */
  orphan_briefs: string[];
}

/** Whether a row waits in an admin queue (Briefs or Meeting summaries). */
export function waitsForAdmin(row: Pick<ContentRow, "type" | "publication_status" | "approval_status">): boolean {
  if (row.type === BRIEF_TYPE) return row.publication_status === "pending";
  if (row.type === MEETING_SUMMARY_TYPE) return row.approval_status === "pending";
  return false;
}

/**
 * The list from the hub's rows. Pure apart from the creator names, which are
 * passed in, so the whole shape is testable without a database.
 */
export function buildContentList(rows: ContentRow[], names: ReadonlyMap<string, string>): ContentList {
  const byId = new Map(rows.map((r) => [r.id, r]));
  // The live (not archived) brief of each source item.
  const briefOf = new Map<string, string>();
  const orphans: string[] = [];
  for (const r of rows) {
    if (r.type !== BRIEF_TYPE || r.status === "archived" || !r.source_process_id) continue;
    briefOf.set(r.source_process_id, r.id);
    const source = byId.get(r.source_process_id);
    if (!source || source.status === "archived") orphans.push(r.id);
  }
  const items = rows
    .filter((r) => r.status !== "archived")
    .map(
      (r): ContentItem => ({
        id: r.id,
        type: r.type,
        title: r.title?.trim() || "(untitled)",
        status: r.status,
        is_sample: Boolean(r.is_sample || r.added_in_demo),
        created_at: r.created_at,
        creator_name: r.created_by ? (names.get(r.created_by) ?? null) : null,
        path: processDetailPath(r.type, r.id),
        waiting_for_admin: waitsForAdmin(r),
        brief_id: briefOf.get(r.id) ?? null,
        source_id: r.type === BRIEF_TYPE ? r.source_process_id : null,
      }),
    );
  return { items, orphan_briefs: orphans };
}

export async function listContent(): Promise<ContentList> {
  const rows = await contentRows();
  const live = rows.filter((r) => r.status !== "archived");
  const creators = await resolveCreators(live.map((r) => r.created_by).filter((id): id is string => !!id));
  const names = new Map([...creators].map(([id, c]) => [id, c.name]));
  return buildContentList(rows, names);
}

export interface BulkArchiveResult {
  /** The ids asked for that are now archived. */
  archived: string[];
  /** Briefs archived because their source item was. */
  briefs: string[];
  /** Ids that could not be archived, with why. */
  failed: Array<{ id: string; error: string }>;
}

/** Check a bulk request's ids and reason before anything changes. */
export function checkBulkRequest(ids: unknown, reason: unknown): { ids: string[]; reason: string } {
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === "string" && id.length > 0)) {
    throw new ValidationError("Choose at least one item to archive.");
  }
  const unique = [...new Set(ids as string[])];
  if (unique.length > BULK_ARCHIVE_MAX) {
    throw new ValidationError(`Archive at most ${BULK_ARCHIVE_MAX} items at a time.`);
  }
  const text = typeof reason === "string" ? reason.trim() : "";
  if (!text) throw new ValidationError("An archive reason is required");
  if (text.length > ARCHIVE_REASON_MAX) {
    throw new ValidationError(`Archive reason must be ${ARCHIVE_REASON_MAX} characters or fewer`);
  }
  return { ids: unique, reason: text };
}

/**
 * Archive each of these items, and the brief of each one that has one. One at
 * a time, so one failure (an item changed under the admin, or already gone)
 * does not stop the rest; the answer says which failed.
 */
export async function archiveMany(rawIds: unknown, adminId: string, rawReason: unknown): Promise<BulkArchiveResult> {
  const { ids, reason } = checkBulkRequest(rawIds, rawReason);
  const rows = await contentRows();
  const { items } = buildContentList(rows, new Map());
  const briefOf = new Map(items.filter((i) => i.brief_id).map((i) => [i.id, i.brief_id as string]));
  const asked = new Set(ids);

  const result: BulkArchiveResult = { archived: [], briefs: [], failed: [] };
  for (const id of ids) {
    try {
      await archiveProcess(id, adminId, reason);
      result.archived.push(id);
    } catch (err) {
      result.failed.push({ id, error: err instanceof Error ? err.message : String(err) });
      continue;
    }
    const brief = briefOf.get(id);
    if (!brief || asked.has(brief)) continue;
    try {
      await archiveProcess(brief, adminId, reason);
      result.briefs.push(brief);
    } catch (err) {
      result.failed.push({ id: brief, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return result;
}
