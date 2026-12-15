// Bringing people back to where they were after the hub takes them somewhere
// else (Adam, 2026-12-15: "drop them back where they were"). A `?return=`
// carries the page they started on; only a local path is ever followed.

import { safeReturnPath } from "../config/pluginRules";

/** Where this person is now: path and query, no hash. */
export function currentPlace(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * The page the email's sign-in link was asked for on (?return=, put in the
 * link by the hub), or "/" when there is none. The sign-in page itself counts
 * as none.
 */
export function returnFromLink(search: string): string {
  return returnFrom(search) ?? "/";
}

/** A `?return=` page to go back to, or null (none, the home page, the sign-in page, or not a local path). */
export function returnFrom(search: string): string | null {
  const back = safeReturnPath(new URLSearchParams(search).get("return"));
  if (!back || back === "/" || back.startsWith("/sign-in")) return null;
  return back;
}

/** `path` with `?return=<place>` added, unless the place is the home page. */
export function withReturn(path: string, place: string): string {
  const back = safeReturnPath(place);
  if (!back || back === "/" || back.split("?")[0] === path) return path;
  return `${path}?return=${encodeURIComponent(back)}`;
}
