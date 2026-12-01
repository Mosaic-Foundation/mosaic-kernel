// civic.announcement module — lifecycle helpers
//
// Announcements are instant-publish: no draft, scheduled, active, or
// closed state. The standard process.status is "finalized" from the
// moment of creation and stays there through edits.
//
// Authorization to edit:
//   - The original author can always edit their own announcement.
//   - An admin can edit an announcement posted as "Admin" (any admin's).
//   - Nobody else edits an official's announcement, admins included (Adam,
//     2026-12-01): an edit would stand publicly as the official's words.
//     An admin can still remove it (with a reason, in the moderation log)
//     and ask the official to change it.

import type { AnnouncementProcessState } from "./models.js";

/**
 * Permission role distinct from the display label (author_role). Used
 * only for authorization decisions.
 */
export type AnnouncementEditorRole = "admin" | "author";

export function canEdit(
  state: AnnouncementProcessState,
  editorId: string,
  editorRole: AnnouncementEditorRole,
): boolean {
  if (state.author_id === editorId) return true;
  return editorRole === "admin" && postedAsAdmin(state);
}

/** Posted as "Admin" (an admin who holds no office), not as an official. */
export function postedAsAdmin(state: Pick<AnnouncementProcessState, "author_role">): boolean {
  return state.author_role === "Admin";
}
