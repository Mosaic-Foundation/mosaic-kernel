// Following (Adam, Dec 24 2026): who follows an item (a proposal, project,
// vote, conversation, event), so what's new on it reaches them in one place:
// the digest's "Things you follow" today, a bell in the hub later.
//
// Following is worked out, not stored: you follow what you made, supported,
// joined or commented on, read from the event log by the events each type's
// manifest declares as creation and participation (src/shared/participation.ts),
// plus the host's own comment event. So the kernel names no type, a type
// installed tomorrow is followed the day it is installed, and nothing needs
// backfilling: what people already did counts. The only rows kept are a
// person's own choices (follow_choices): Follow on something they never took
// part in, or Unfollow, which holds however much more they take part.
//
// Never from a ballot: who voted on what stays out of following entirely.

import { forHub, type HubDb } from "../db/forHub.js";
import { currentHubId } from "../config/hubContext.js";
import { readAll } from "../db/readAll.js";
import { inChunks } from "../db/inChunks.js";
import { getManifests } from "../processes/registry.js";
import { HOST_PARTICIPATION } from "../shared/participation.js";
import { describeCommentTarget } from "./commentTargets.js";

function db(): HubDb {
  return forHub(currentHubId());
}

/** Ballots: a vote is secret, so casting one never makes anyone a follower. */
const NEVER_FOLLOWS = new Set(["civic.process.vote_submitted"]);

/** The events whose actor follows the item: each type's creation and participation, and a comment. */
export function followEventTypes(): string[] {
  const out = new Set<string>(HOST_PARTICIPATION);
  for (const m of getManifests()) {
    const d = m.participation;
    if (!d) continue;
    for (const e of d.creation) out.add(e);
    if (Array.isArray(d.participation)) for (const e of d.participation) out.add(e);
  }
  for (const e of NEVER_FOLLOWS) out.delete(e);
  return [...out].sort();
}

/** An actor that is a person: not a system process, not an anonymous comment. */
function isPerson(actor: string | null | undefined): actor is string {
  return !!actor && actor !== "anonymous" && actor !== "system" && !actor.startsWith("system:");
}

interface ChoiceRow {
  user_id: string;
  target_id: string;
  following: boolean;
}

/**
 * Who follows each of these items: everyone who made it or took part in it,
 * the item's maker as its owner reports it, and everyone who pressed Follow,
 * less everyone who pressed Unfollow. For the digest; never shown to anyone.
 */
export async function followersOf(targetIds: readonly string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  const ids = [...new Set(targetIds)];
  if (ids.length === 0) return out;
  for (const id of ids) out.set(id, new Set());
  const types = followEventTypes();

  const acts = await inChunks(ids, (chunk) =>
    readAll((from, to) =>
      db()
        .from("events")
        .select<{ process_id: string; actor: string | null }>("process_id, actor")
        .in("process_id", chunk)
        .in("event_type", types)
        .order("id", { ascending: true })
        .range(from, to),
    ),
  );
  for (const a of acts) if (isPerson(a.actor)) out.get(a.process_id)?.add(a.actor);

  for (const id of ids) {
    const maker = (await describeCommentTarget(id))?.authorId;
    if (isPerson(maker)) out.get(id)!.add(maker);
  }

  const choices = await inChunks(ids, (chunk) =>
    db().from("follow_choices").select<ChoiceRow>("user_id, target_id, following").in("target_id", chunk),
  );
  for (const c of choices) {
    const set = out.get(c.target_id);
    if (!set) continue;
    if (c.following) set.add(c.user_id);
    else set.delete(c.user_id);
  }
  return out;
}

/** Whether this person follows this item, and whether that is their own choice or from taking part. */
export async function followState(
  userId: string,
  targetId: string,
): Promise<{ following: boolean; chosen: boolean }> {
  const [choice] = await db()
    .from("follow_choices")
    .select<ChoiceRow>("user_id, target_id, following")
    .eq("user_id", userId)
    .eq("target_id", targetId);
  if (choice) return { following: choice.following, chosen: true };
  if ((await describeCommentTarget(targetId))?.authorId === userId) return { following: true, chosen: false };
  const took = await db()
    .from("events")
    .count()
    .eq("process_id", targetId)
    .eq("actor", userId)
    .in("event_type", followEventTypes());
  return { following: took > 0, chosen: false };
}

/** Record a person's own Follow (true) or Unfollow (false) on an item. */
export async function chooseFollowing(userId: string, targetId: string, following: boolean): Promise<void> {
  await db()
    .from("follow_choices")
    .upsert(
      { user_id: userId, target_id: targetId, following, updated_at: new Date().toISOString() },
      { onConflict: "hub_id,user_id,target_id" },
    );
}
