// Following (2026-12-24): whether the signed-in person follows an item, and
// their own Follow / Unfollow (src/services/follows.ts). The item is a process
// or something a package takes comments on (a proposal).

import { NotFoundError, ValidationError } from "../errors/index.js";
import { route } from "../http/route.js";
import { getAuthUser, resolveCallerId } from "../middleware/auth.js";
import { describeCommentTarget } from "../services/commentTargets.js";
import { chooseFollowing, followState } from "../services/follows.js";

async function requireTarget(id: string): Promise<void> {
  if (!(await describeCommentTarget(id))) throw new NotFoundError("Not found");
}

/** GET /process/:id/follow — public; someone signed out follows nothing. */
export const handleGetFollow = route(async (req, res) => {
  const id = req.params.id as string;
  const userId = await resolveCallerId(req);
  if (!userId) {
    res.json({ following: false, chosen: false });
    return;
  }
  await requireTarget(id);
  res.json(await followState(userId, id));
});

/** PUT /process/:id/follow { following: boolean } — the person's own choice. */
export const handleSetFollow = route(async (req, res) => {
  const id = req.params.id as string;
  const following = (req.body as { following?: unknown } | undefined)?.following;
  if (typeof following !== "boolean") throw new ValidationError("following must be true or false");
  await requireTarget(id);
  const user = getAuthUser(res);
  await chooseFollowing(user.id, id, following);
  res.json({ following, chosen: true });
});
