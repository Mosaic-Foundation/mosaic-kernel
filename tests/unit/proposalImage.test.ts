// A proposal's picture (2026-12-09): only an upload the hub made for this type
// is kept, on the process row's state; null or no URL removes it.

import { describe, expect, it } from "vitest";
import { imageOnState, proposalImageOf } from "../../packages/civic.proposals/image.js";
import proposalAdapter from "../../packages/civic.proposals/handler.js";
import { PROPOSAL_MANIFEST } from "../../packages/civic.proposals/manifest.js";
import { proposalDraftKind } from "../../packages/civic.proposals/draftKind.js";

const OWN = "https://store.example/hubs/h1/types/civic.proposal/abc.webp";

describe("proposalImageOf", () => {
  it("keeps this type's upload with its description", () => {
    expect(proposalImageOf({ url: OWN, alt: "  A skate park  " })).toEqual({ url: OWN, alt: "A skate park" });
  });

  it("clears on null, missing or empty URL", () => {
    expect(proposalImageOf(null)).toBeNull();
    expect(proposalImageOf(undefined)).toBeNull();
    expect(proposalImageOf({ url: "  ", alt: "x" })).toBeNull();
  });

  it("refuses anything the hub did not store for proposals", () => {
    expect(() => proposalImageOf({ url: "https://evil.example/x.png" })).toThrow(/Upload it again/);
    expect(() => proposalImageOf({ url: "https://store.example/hubs/h1/types/civic.event/a.webp" })).toThrow();
    expect(() => proposalImageOf({ url: "javascript:alert(1)//types/civic.proposal/" })).toThrow();
    expect(() => proposalImageOf({ url: "not a url" })).toThrow();
    expect(() => proposalImageOf("https://x")).toThrow();
  });

  it("refuses a description over 200 characters", () => {
    expect(() => proposalImageOf({ url: OWN, alt: "x".repeat(201) })).toThrow(/at most 200/);
  });
});

describe("process.set_image", () => {
  const declared = PROPOSAL_MANIFEST.descriptor.actions.find((a) => a.name === "process.set_image");

  it("is open to the author and admins only, never to residents at large", () => {
    expect(declared?.callers).toEqual(["creator", "admin"]);
    expect(declared?.to).toBeNull();
  });

  it("lets an admin who did not write it remove the image, never choose one (2026-12-11)", async () => {
    const process = { id: "p2", createdBy: "author", state: { image: { url: OWN, alt: "x" } } } as never as Parameters<typeof proposalAdapter.handleAction>[0];
    const act = (actor: string, image: unknown) =>
      proposalAdapter.handleAction(process, { type: "process.set_image", actor, payload: { image }, at: new Date().toISOString() } as never);
    await expect(act("admin", { url: OWN, alt: "other" })).rejects.toThrow(/Only the person who wrote/);
    expect(process.state).toEqual({ image: { url: OWN, alt: "x" } });
    await act("admin", null);
    expect(process.state).toEqual({});
  });

  it("starts a proposal with the image its draft chose, and none otherwise", () => {
    expect(proposalAdapter.initializeState({ image: { url: OWN, alt: "park" } })).toEqual({ image: { url: OWN, alt: "park" } });
    expect(proposalAdapter.initializeState({})).toEqual({});
  });

  it("writes the picture to state, and removes it, leaving the rest of state alone", async () => {
    const process = { id: "p1", createdBy: "u1", state: { archive: { x: 1 } } } as never as Parameters<typeof proposalAdapter.handleAction>[0];
    const act = (image: unknown) =>
      proposalAdapter.handleAction(process, { type: "process.set_image", actor: "u1", payload: { image }, at: new Date().toISOString() } as never);

    await act({ url: OWN, alt: "park" });
    expect(process.state).toEqual({ archive: { x: 1 }, image: { url: OWN, alt: "park" } });
    expect(imageOnState(process)).toEqual({ url: OWN, alt: "park" });

    await act(null);
    expect(process.state).toEqual({ archive: { x: 1 } });
    expect(imageOnState(process)).toBeNull();
  });
});

describe("the draft's featured image", () => {
  const base = {
    title: "Skate park", description: "", sources: "", considerations: "", category: "idea",
    proposal_duration_ms: 14 * 24 * 60 * 60 * 1000, assistant_helped: false,
  };
  it("goes on the new process's state, and on a revision's", async () => {
    const out = await proposalDraftKind.build({ ...base, image_url: OWN, image_alt: " A park " } as never);
    expect(out.state).toEqual({ image: { url: OWN, alt: "A park" } });
    expect(out.revise?.state).toEqual({ image: { url: OWN, alt: "A park" } });
  });
  it("is left out when none was chosen", async () => {
    const out = await proposalDraftKind.build({ ...base, image_url: null, image_alt: null } as never);
    expect(out.state).toEqual({});
  });
  it("refuses a URL the hub did not store for proposals", () => {
    const write = proposalDraftKind.spec.fields.image_url!.write!;
    expect(write(OWN)).toBe(OWN);
    expect(write(null)).toBeNull();
    expect(() => write("https://evil.example/x.png")).toThrow(/Upload it again/);
  });
});
