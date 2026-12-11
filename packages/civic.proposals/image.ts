// A proposal's image (Adam, 2026-12-09): optional, added when it is written
// or later by its author or an admin (process.set_image). Kept on the process
// row's state as { url, alt }, the shape an event keeps its image in, so the
// hub's share preview finds it without a column of its own.

import { ValidationError, type Process } from "@civic-social/plugin-sdk";

export interface ProposalImage {
  url: string;
  alt: string;
}

/** As long as the shared picker lets a description be. */
const ALT_MAX = 200;

/** Where the hub's upload route stores this type's images. */
const OWN_PREFIX = "/types/civic.proposal/";

/**
 * The image an action was given, checked: a URL the hub's upload route made
 * for this type (nothing else is stored or shown), with its description.
 * Null clears it.
 */
export function proposalImageOf(value: unknown): ProposalImage | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") throw invalid();
  const { url, alt } = value as { url?: unknown; alt?: unknown };
  const u = typeof url === "string" ? url.trim() : "";
  if (!u) return null;
  let parsed: URL;
  try {
    parsed = new URL(u);
  } catch {
    throw invalid();
  }
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || !parsed.pathname.includes(OWN_PREFIX)) {
    throw invalid();
  }
  return { url: parsed.toString(), alt: imageAltOf(alt) };
}

/** An image's description, checked: trimmed, at most ALT_MAX characters. */
export function imageAltOf(alt: unknown): string {
  const text = typeof alt === "string" ? alt.trim() : "";
  if (text.length > ALT_MAX) {
    throw new ValidationError(`The image's description can be at most ${ALT_MAX} characters.`, "image_alt_too_long");
  }
  return text;
}

/** The image on a proposal's process row, or null. */
export function imageOnState(process: Pick<Process, "state">): ProposalImage | null {
  const image = (process.state as Record<string, unknown> | undefined)?.image as Partial<ProposalImage> | undefined;
  return image && typeof image.url === "string" && image.url ? { url: image.url, alt: typeof image.alt === "string" ? image.alt : "" } : null;
}

function invalid(): ValidationError {
  return new ValidationError("That image can't be used. Upload it again.", "image_invalid");
}
