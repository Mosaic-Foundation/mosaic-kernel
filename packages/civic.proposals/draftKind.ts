// What a proposal draft stores and what submitting it creates (a DraftKind:
// the routes, the controller, the claim against a double submit and the Code
// of Conduct gate are the hub's, src/controllers/draftController.ts).

import { ValidationError, type Draft, DAY_MS, lines, type DraftKind } from "@civic-social/plugin-sdk";
import { imageAltOf, proposalImageOf } from "./image.js";

const VALID_CATEGORIES = new Set(["issue", "idea", "project", "concern"]);
/** The proposal_drafts.proposal_duration_ms column default (6 weeks). */
const DEFAULT_PROPOSAL_DURATION_MS = 42 * DAY_MS;

export type ProposalDraft = Draft<{
  category: string | null;
  considerations: string;
  proposal_duration_ms: number;
  steward_approved: boolean | null;
  image_url: string | null;
  image_alt: string | null;
}>;

export const proposalDraftKind: DraftKind<ProposalDraft> = {
  tag: "proposal",
  spec: {
    processType: "civic.proposal",
    table: "proposal_drafts",
    idPrefix: "pdraft",
    fields: {
      category: {
        write: (v) => {
          if (v && !VALID_CATEGORIES.has(String(v))) throw new ValidationError("Invalid category");
          return v;
        },
      },
      considerations: { read: (v) => (v as string | null) ?? "", write: (v) => v, checked: true },
      proposal_duration_ms: {
        write: (v) => {
          const dur = Number(v);
          // 2 weeks to 3 months: the 6-month option was retired 2026-08-28
          // when every duration-bearing type adopted the same picker.
          if (isNaN(dur) || dur < 14 * DAY_MS || dur > 90 * DAY_MS) {
            throw new ValidationError("Duration must be between 2 weeks and 3 months");
          }
          return dur;
        },
      },
      steward_approved: {},
      // Its featured image (0.5.0): an upload the hub stored for this type,
      // and what it shows. Checked again when the draft is submitted.
      image_url: {
        read: (v) => (v as string | null) ?? null,
        write: (v) => proposalImageOf(v ? { url: v } : null)?.url ?? null,
      },
      image_alt: {
        // Others read it (screen readers), so the Code of Conduct check does too.
        coc: "The image's description",
        read: (v) => (v as string | null) ?? null,
        write: (v) => (v == null ? null : imageAltOf(v)),
      },
    },
    createDefaults: (input) => ({ category: input.category ?? null }),
    generatedFields: ["considerations"],
  },
  createInput(body) {
    const category = body.category;
    if (category && !VALID_CATEGORIES.has(String(category))) {
      throw new ValidationError("Invalid category. Must be: issue, idea, or project");
    }
    return { category };
  },
  missing: (d) => (d.title.trim() ? null : "Title is required"),
  build(d) {
    let description = d.description.trim();
    if (d.considerations.trim()) {
      description = description
        ? `${description}\n\nConsiderations:\n${d.considerations.trim()}`
        : `Considerations:\n${d.considerations.trim()}`;
    }
    // A missing or NaN duration would make the closing date an Invalid Date
    // and crash toISOString(); fall back to the column default.
    const candidate = Number(d.proposal_duration_ms);
    // Its featured image lives on the process row's state (as an image added
    // later does), so the page, the feed card and link previews find it.
    const image = proposalImageOf(d.image_url ? { url: d.image_url, alt: d.image_alt ?? "" } : null);
    const state = image ? { image } : {};
    return {
      title: d.title.trim(),
      description: description || "",
      state,
      revise: { state },
      content: {
        optional_links: lines(d.sources),
        category: d.category ?? null,
        assistant_helped: d.assistant_helped,
        proposal_duration_ms: Number.isFinite(candidate) && candidate > 0 ? candidate : DEFAULT_PROPOSAL_DURATION_MS,
      },
    };
  },
};
