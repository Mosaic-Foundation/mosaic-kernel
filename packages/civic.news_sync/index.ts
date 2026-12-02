// The News Sync plugin package (docs/PLUGIN-PACKAGE.md): its manifest, and
// what the hub runs when it loads it: the News item type, its page's read,
// and the job that copies a hub's news feed in.

import type { PluginPackage } from "@civic-social/plugin-sdk";
import manifest from "./manifest.js";
import handler from "./handler.js";
import routes from "./routes.js";
import adminRoutes from "./adminRoutes.js";
import { newsSyncJob } from "./job.js";
import { newsSyncHost } from "./host.js";
import { feedSettingProblem } from "./feeds.js";

const newsSyncPackage: PluginPackage = {
  name: "@civic-social/plugin-news-sync",
  version: "0.3.1",
  displayName: "News sync",
  manifest,
  server(host) {
    newsSyncHost.bind(host);
    return {
      handler,
      routes: [{ path: "/news", router: routes }],
      // The panel's Test feed (./testFeed.ts).
      adminRoutes: [{ path: "/news-sync", router: adminRoutes }],
      jobs: { news_sync: newsSyncJob },
      // Its feed lists' check on save (./feeds.ts): ids, kinds, addresses, label lengths.
      checkSetting: feedSettingProblem,
    };
  },
};

export default newsSyncPackage;
