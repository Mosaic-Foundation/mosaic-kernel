// Meeting-summary routes.
//
//   /meeting-summary/:id            — public GET of published summaries
//   /meeting-summary/:id/transcript — its transcript, once kept (0.4.0)
//   /meeting-summary/search?q=      — every published meeting where a phrase was said
//
// The scheduled run is the "meeting_summary" job (./job.ts), which the hub's
// job list (src/jobs/registry.ts) schedules. Admin routes (GET/PATCH list,
// GET/POST :id/approve) are ./adminRoutes.ts, mounted on /admin/meeting-summaries
// behind the hub's admin check.

import { Router } from "express";
import {
  handleGetMeetingTranscript,
  handleGetPublicMeetingSummary,
  handleSearchMeetingTranscripts,
} from "./controller.js";

const publicRouter = Router();
// Before /:id, or "search" would be read as an id.
publicRouter.get("/search", handleSearchMeetingTranscripts);
publicRouter.get("/:id/transcript", handleGetMeetingTranscript);
publicRouter.get("/:id", handleGetPublicMeetingSummary);

export default publicRouter;
