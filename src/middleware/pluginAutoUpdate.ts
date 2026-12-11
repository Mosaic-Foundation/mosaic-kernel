// Plugin updates that ask for nothing new, taken as soon as a hub's server
// sees them (2026-12-11; src/services/pluginInstall.ts, autoUpdateOnSight).
// After awaitPackages, so the loader's verdict is known; before every route,
// so the request that follows (an admin's Plugins page) already sees the new
// versions. Once per hub per set of mounted versions on each server; never
// fails the request.

import type { RequestHandler } from "express";
import { autoUpdateOnSight } from "../services/pluginInstall.js";

export const pluginAutoUpdateOnSight: RequestHandler = (_req, _res, next) => {
  autoUpdateOnSight().then(
    () => next(),
    () => next(),
  );
};
