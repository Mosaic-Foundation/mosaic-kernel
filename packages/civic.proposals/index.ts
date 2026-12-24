// The proposal plugin package (docs/PLUGIN-PACKAGE.md): its manifest, and what
// the hub runs when it loads it.

import type { PluginPackage } from "@civic-social/plugin-sdk";
import manifest from "./manifest.js";
import handler from "./handler.js";
import routes from "./routes.js";
import adminRoutes from "./adminRoutes.js";
import { proposalDraftKind } from "./draftKind.js";
import { proposalsStore } from "./store.js";
import { createProposalsStore } from "./storeImpl.js";
import { clearProposals, getProposal, proposalExists } from "./service.js";
import { proposalSamples } from "./samples.js";

const proposalPackage: PluginPackage = {
  name: "@civic-social/plugin-proposal",
  version: "0.5.2",
  displayName: "Proposals",
  manifest,
  server(host) {
    proposalsStore.bind(createProposalsStore(host.db));
    return {
      handler,
      drafts: { kind: proposalDraftKind },
      routes: [{ path: "/proposals", router: routes }],
      adminRoutes: [{ path: "/proposals", router: adminRoutes }],
      // A proposal takes comments before it becomes a vote (kernel step 3).
      // describe: its title, page and author, for the comment list's
      // "Author" label and the digest's "Replies to you" (2026-12-24).
      inputTargets: {
        phase: "proposal",
        exists: (id) => proposalExists(id),
        describe: async (id) => {
          const p = await getProposal(id);
          if (!p || p.status === "archived") return null;
          return { title: p.title, path: `/proposal/${p.id}`, authorId: p.submitted_by || null };
        },
      },
      dev: { reset: () => clearProposals() },
      samples: proposalSamples(host.db),
    };
  },
};

export default proposalPackage;
