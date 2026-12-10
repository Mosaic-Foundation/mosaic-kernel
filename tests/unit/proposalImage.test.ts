// A proposal's picture (2026-12-09): only an upload the hub made for this type
// is kept, on the process row's state; null or no URL removes it.

import { describe, expect, it } from "vitest";
import { imageOnState, proposalImageOf } from "../../packages/civic.proposals/image.js";
import proposalAdapter from "../../packages/civic.proposals/handler.js";
import { PROPOSAL_MANIFEST } from "../../packages/civic.proposals/manifest.js";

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

  it("writes the picture to state, and removes it, leaving the rest of state alone", async () => {
    const process = { id: "p1", state: { archive: { x: 1 } } } as never as Parameters<typeof proposalAdapter.handleAction>[0];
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
