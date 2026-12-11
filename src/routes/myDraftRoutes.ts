// "Your drafts" (My submissions): a resident's unfinished drafts of every
// kind, and discarding one. See src/services/myDrafts.ts.

import { Router } from "express";
import { getAuthUser, requireResident } from "../middleware/auth.js";
import { route } from "../http/route.js";
import { discardMyDraft, listMyDrafts } from "../services/myDrafts.js";

const router = Router();
router.use(requireResident);

router.get(
  "/",
  route(async (_req, res) => {
    res.json(await listMyDrafts(getAuthUser(res).id));
  }),
);

router.post(
  "/:processType/:id/discard",
  route(async (req, res) => {
    await discardMyDraft(getAuthUser(res).id, req.params.processType as string, req.params.id as string);
    res.json({ ok: true });
  }),
);

export default router;
