// News Sync's admin routes, under /admin/news-sync (the hub's /admin router
// checks the caller is an admin of this hub first).

import { Router } from "express";
import { handleTestFeed } from "./testFeed.js";

const router = Router();
router.post("/test-feed", handleTestFeed);

export default router;
