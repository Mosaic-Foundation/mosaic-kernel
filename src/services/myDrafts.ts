// "Your drafts" on My submissions: a resident's unfinished drafts of every
// drafting kind, so someone who leaves a form half done can come back to it.
// Every drafting form already saves to its kind's drafts table as the person
// types; until this, nothing listed them, so "New proposal" again started blank.
//
// Listed: the caller's drafts still "drafting", of a kind whose plugin is on
// and mounted, with a title or description typed, that no review holds (a
// draft behind a submission, or reopened to edit a live item, is reached
// from that submission or item, and submitting it from here would make a
// second one).
//
// Expiry: a draft nobody has touched for DRAFT_EXPIRY_DAYS is set aside
// ("abandoned") the next time its owner's list is read. No scheduled job and
// no migration: the row stays, hidden, like a draft the person discarded.

import { loadedPackages } from "../plugins/loader.js";
import { isPackageMounted } from "../plugins/mountedState.js";
import { isPluginEnabledSync } from "./hubSettings.js";
import { memberCreation } from "../processes/descriptorTypes.js";
import { draftPathFor } from "../processes/registry.js";
import { getDraft, listUserDrafts, setDraftStatus, type DraftSpec } from "../modules/civic.drafts/index.js";
import { reviewStore } from "../modules/civic.review/store.js";
import { NotFoundError } from "../errors/index.js";
import { DAY_MS } from "../processes/draftKinds.js";

/** Days an untouched draft is kept. Adam asked that drafts not sit forever (Dec 9 2026). */
export const DRAFT_EXPIRY_DAYS = 30;

export interface MyDraft {
  id: string;
  process_type: string;
  /** "Proposal", "Vote": the type's name in lists that mix types. */
  type_label: string;
  title: string;
  updated_at: string;
  /** When it is set aside unless touched again. */
  expires_at: string;
  /** The form to finish it in. */
  path: string;
}

interface Kind {
  spec: DraftSpec;
  label: string;
}

/** The drafting kinds a resident can use on this hub now. */
function liveKinds(): Kind[] {
  const kinds: Kind[] = [];
  for (const p of loadedPackages()) {
    const kind = p.server.drafts?.kind;
    if (!kind || !memberCreation(p.pkg.manifest.descriptor.creation)?.drafts) continue;
    if (!isPackageMounted(p.pkg.name) || !isPluginEnabledSync(p.plugin)) continue;
    const display = p.pkg.manifest.descriptor.display;
    kinds.push({ spec: kind.spec, label: display?.name ?? display?.label ?? kind.spec.processType });
  }
  return kinds;
}

/** Pure: when an untouched draft expires. */
export function expiresAt(updatedAt: string): Date {
  return new Date(new Date(updatedAt).getTime() + DRAFT_EXPIRY_DAYS * DAY_MS);
}

export async function listMyDrafts(userId: string, now = new Date()): Promise<MyDraft[]> {
  const kinds = liveKinds();
  const held = new Set(
    (await reviewStore.get().reviewsOfCreator(userId)).map((r) => r.draft_id).filter((id): id is string => !!id),
  );
  const out: MyDraft[] = [];
  for (const k of kinds) {
    for (const d of await listUserDrafts(k.spec, userId, "drafting")) {
      if (held.has(d.id)) continue;
      if (!d.title.trim() && !d.description.trim()) continue;
      const expires = expiresAt(d.updated_at);
      if (expires <= now) {
        await setDraftStatus(k.spec, d.id, "abandoned");
        continue;
      }
      const path = draftPathFor(k.spec.processType, d.id);
      if (!path) continue;
      out.push({
        id: d.id,
        process_type: k.spec.processType,
        type_label: k.label,
        title: d.title.trim(),
        updated_at: d.updated_at,
        expires_at: expires.toISOString(),
        path,
      });
    }
  }
  return out.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

/** Discard one of the caller's listed drafts. 404 for anyone else's, or one no longer drafting. */
export async function discardMyDraft(userId: string, processType: string, draftId: string): Promise<void> {
  const kind = liveKinds().find((k) => k.spec.processType === processType);
  if (!kind) throw new NotFoundError("Draft not found");
  const draft = await getDraft(kind.spec, draftId);
  if (!draft || draft.user_id !== userId || draft.status !== "drafting") throw new NotFoundError("Draft not found");
  const held = (await reviewStore.get().reviewsOfCreator(userId)).some((r) => r.draft_id === draftId);
  if (held) throw new NotFoundError("Draft not found");
  await setDraftStatus(kind.spec, draftId, "abandoned");
}
