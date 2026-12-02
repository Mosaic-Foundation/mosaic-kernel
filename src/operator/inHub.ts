// Work the control plane does inside one hub's own scope, as a request for
// that hub would run it: the sample seed, the admin invite, and (for the
// start page) the handoff session. Shared by the console (./router.ts) and
// the start page (./startRouter.ts).

import { getHubBySlug } from "../db/hubs.js";
import { fetchHubSettings } from "../db/hubSettingsStore.js";
import { withHubScope } from "../config/hubContext.js";
import { seedSampleContent, type SampleSeedReport } from "../services/sampleSeed.js";
import { ensureStarterWordcloud, type StarterOutcome } from "../services/starterWordcloud.js";
import { sendAdminInvites, type InviteReport } from "../services/adminInvite.js";
import { createHandoffSession } from "../modules/civic.auth/index.js";
import { uiBaseUrl } from "../utils/baseUrl.js";
import { getAdminEmailsSync } from "../services/hubSettings.js";
import { ForbiddenError } from "../errors/index.js";

/** Run `fn` with the hub in scope (its row and settings, read fresh). */
export async function inHubScope<T>(hubId: string, fn: () => Promise<T>): Promise<T> {
  const row = await getHubBySlug(hubId);
  if (!row) throw new Error(`hub ${hubId} not found`);
  const settings = await fetchHubSettings(hubId);
  return withHubScope(row, settings, fn);
}

/** Seed the sample content inside the hub's own scope. */
export async function seedSampleInHub(hubId: string): Promise<SampleSeedReport> {
  return inHubScope(hubId, () => seedSampleContent());
}

/**
 * Every new hub starts with an open word cloud in its strip (admin menu
 * slice, 2026-10-13): after the samples, so a hub whose samples include one
 * keeps that and gets the starter only when the sample goes. The hub exists
 * either way; a failure is reported, and scripts/add-starter-wordcloud.ts adds
 * it later.
 */
export async function addStarterWordcloud(hubId: string, by: string): Promise<StarterOutcome | { error: string }> {
  try {
    return await inHubScope(hubId, () => ensureStarterWordcloud(by));
  } catch (err) {
    console.error(`[control] starter word cloud for ${hubId} failed`, err);
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** Email the admin invite from inside the hub's scope (sender, link and mode are the hub's). */
export async function inviteAdmins(hubId: string, emails: readonly string[]): Promise<InviteReport> {
  if (emails.length === 0) return { sent: [], not_sent: [] };
  try {
    return await inHubScope(hubId, () => sendAdminInvites(emails));
  } catch (err) {
    console.error(`[control] admin invite for ${hubId} failed`, err);
    return { sent: [], not_sent: emails.map((email) => ({ email, reason: "The email could not be sent." })) };
  }
}

/**
 * Where to send a person who has just created this hub: its front page with
 * a two-minute handoff token in the fragment, which the hub's page swaps
 * for a session (POST /auth/handoff). Creates their account on the hub.
 */
/** A hub's own sign-in page, for an invite that has already made it (pilot readiness 3). */
export async function hubSignInUrl(hubId: string): Promise<string> {
  return inHubScope(hubId, async () => `${uiBaseUrl()}/sign-in`);
}

/**
 * How long after a hub is made its creator can still be handed a signed-in
 * link (security audit 2026-11-14, H1 fix 2). The start page asks within
 * seconds; sample content can take a minute or two.
 */
export const HANDOFF_WINDOW_MS = 15 * 60 * 1000;

/**
 * The handoff mints a full sign-in for an address, so the operator token
 * could otherwise sign in as anyone on any hub. It is only for the start
 * page's one job: the address must be on the hub's admin list, and the hub
 * must be under HANDOFF_WINDOW_MS old. Anything else is refused (403).
 */
export function handoffRefusal(
  hub: { created_at: string },
  admins: readonly string[],
  email: string,
  now = Date.now(),
): string | null {
  const address = email.trim().toLowerCase();
  if (!address || !admins.map((a) => a.trim().toLowerCase()).includes(address)) {
    return "A sign-in link is only made for one of the hub's admins.";
  }
  const created = Date.parse(hub.created_at);
  if (!Number.isFinite(created) || now - created > HANDOFF_WINDOW_MS || now < created - 60_000) {
    return "A sign-in link is only made in the first minutes after a hub is created. Sign in on the hub with your email instead.";
  }
  return null;
}

export async function handoffUrl(hubId: string, email: string, agreedLegalVersion?: string): Promise<string> {
  const row = await getHubBySlug(hubId);
  if (!row) throw new Error(`hub ${hubId} not found`);
  return inHubScope(hubId, async () => {
    const refusal = handoffRefusal(row, getAdminEmailsSync(), String(email ?? ""));
    if (refusal) {
      console.warn(`[operator] handoff refused for ${hubId}: ${refusal}`);
      throw new ForbiddenError(refusal, "handoff_refused");
    }
    const token = await createHandoffSession(email, agreedLegalVersion);
    return `${uiBaseUrl()}/#handoff=${encodeURIComponent(token)}`;
  });
}
