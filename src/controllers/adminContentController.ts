// The admin's All content list and bulk archive (services/contentCleanup.ts).
//
//   GET  /admin/content           every item that is not archived, any type
//   POST /admin/content/archive   { ids, reason } archives them, and their briefs

import { route } from "../http/route.js";
import { getAuthUser } from "../middleware/auth.js";
import { archiveMany, listContent, BULK_ARCHIVE_MAX } from "../services/contentCleanup.js";
import { getProcessHandler } from "../processes/registry.js";

export const handleListContent = route(async (_req, res) => {
  const list = await listContent();
  const items = list.items.map((i) => ({
    ...i,
    type_label: getProcessHandler(i.type)?.type ?? i.type,
  }));
  res.json({ items, count: items.length, orphan_briefs: list.orphan_briefs, batch_max: BULK_ARCHIVE_MAX });
});

export const handleBulkArchive = route(async (req, res) => {
  const adminId = getAuthUser(res).id;
  const body = (req.body ?? {}) as Record<string, unknown>;
  res.json(await archiveMany(body.ids, adminId, body.reason));
});
