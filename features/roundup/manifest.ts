// The Roundup feature's manifest (src/processes/manifest.ts's
// FeatureManifest). Plain data: the host reads its tables, its job and its
// Plugins entry without loading its code.

import { defineFeatureManifest } from "../../src/processes/manifest.js";

export const ROUNDUP_MANIFEST = defineFeatureManifest({
  feature: "roundup",
  tables: [
    {
      name: "roundup_issues",
      rows: "export",
      key: ["hub_id", "id"],
      holds: "each roundup the hub made: its period, the items it listed, and which places an admin shared it to",
    },
    {
      name: "roundup_marks",
      rows: "omit",
      key: ["hub_id"],
      reason: "the day this host last checked for a roundup; the next host checks again",
      holds: "the local day the roundup job last looked at, so it looks once a day",
    },
  ],
  requiredSchema: [
    {
      table: "roundup_issues",
      columns: ["hub_id", "id", "period_from", "period_to", "published_at", "sections", "shared"],
      owner: "features/roundup",
    },
    { table: "roundup_marks", columns: ["hub_id", "checked_day", "updated_at"], owner: "features/roundup" },
  ],
  jobs: [
    {
      id: "roundup",
      plugin: "roundup",
      path: "/roundup/run",
      // Hourly: a roundup is due from 8 in the morning, hub time, on its day.
      schedule: "25 * * * *",
      description: "Roundup: on its day, make the hub's roundup page and email admins the text to share",
    },
  ],
  // A roundup's page gets a link preview of its own (FeatureServer.shareMeta).
  sharePaths: ["/roundup"],
  // Off until a hub switches it on: it emails the hub's admins.
  pluginSection: {
    order: 175,
    name: "Roundup",
    what: "A regular page of what's happening on the hub, with text ready to paste into Facebook groups and other places, emailed to admins when it's ready.",
    fields: [
      { key: "plugin.roundup.interval", kind: "choice", options: ["weekly", "fortnightly", "monthly"] },
      { key: "plugin.roundup.day", kind: "choice", options: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] },
      { key: "plugin.roundup.opening", kind: "text", maxLength: 200 },
      { key: "plugin.roundup.places", kind: "textarea", maxLength: 5000 },
    ],
    defaultOn: false,
    words: ["roundup", "round-up", "weekly update", "newsletter", "facebook", "facebook groups", "share", "social media", "outreach"],
  },
});
