// The words of the end-date line under every process page's header
// (Adam, 2026-12-01: "it should be more prominent, saying ends January 9,
// 2027"). Pure, so it is tested without a browser (processEnds.test.ts).

import type { ProcessEnds } from "../services/api";

/** The zone as an option, or none when it is unset or not one the browser knows. */
function zone(timeZone: string | null): { timeZone?: string } {
  if (!timeZone) return {};
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return { timeZone };
  } catch {
    return {};
  }
}

/** "January 9, 2027 at 2:41 PM" in the hub's zone. */
export function endsDate(iso: string, timeZone: string | null): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", ...zone(timeZone) });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", ...zone(timeZone) });
  return `${date} at ${time}`;
}

/**
 * "Ends January 9, 2027 at 2:41 PM" while it is open, "Ended …" once it
 * closed at its deadline, and null otherwise. A process an admin closed
 * early gets no line here: the closed-early note just below says when and
 * why, and two lines would say the same thing.
 */
export function endsLine(ends: ProcessEnds | null | undefined, timeZone: string | null): string | null {
  if (!ends?.at) return null;
  if (ends.state === "open") return `Ends ${endsDate(ends.at, timeZone)}`;
  if (ends.state === "ended") return `Ended ${endsDate(ends.at, timeZone)}`;
  return null;
}
