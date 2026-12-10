// Proposal routes — user-facing proposal submission and endorsement
//
// GET  /proposals           — list proposals                (public)
// GET  /proposals/:id       — get proposal detail           (public)
// POST /proposals/:id/support — endorse a proposal          (requireResident)
// DELETE /proposals/:id/support — withdraw support           (requireResident)
// PUT  /proposals/:id/image — add, change or remove its picture (author or admin)
//
// A proposal is created through drafts and review. POST /proposals, which
// published one with no review and no Code of Conduct check, was removed
// 2026-10-12.

import { Router } from "express";
import {
  handleListProposals,
  handleGetProposal,
  handleSupportProposal,
  handleUnsupportProposal,
  handleSetProposalImage,
} from "./controller.js";
import { requireResident } from "@civic-social/plugin-sdk";

const router = Router();

router.get("/", handleListProposals);
router.get("/:id", handleGetProposal);
router.post("/:id/support", requireResident, handleSupportProposal);
router.delete("/:id/support", requireResident, handleUnsupportProposal);
router.put("/:id/image", requireResident, handleSetProposalImage);

export default router;
