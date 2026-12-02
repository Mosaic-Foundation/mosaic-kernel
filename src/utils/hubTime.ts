// A hub's own clock.
//
// Scheduled jobs run on UTC (Vercel Cron has no other zone); a hub chooses
// times in its own zone. These helpers are the one place that converts, so a
// job asks "is it the hub's send hour?" rather than doing zone arithmetic.

/** Is `zone` an IANA time zone this runtime knows? */
export function isValidTimeZone(zone: string): boolean {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** `zone` when it is a real time zone, UTC otherwise. */
export function resolveTimeZone(zone: string | null | undefined): string {
  const z = zone?.trim() ?? "";
  return isValidTimeZone(z) ? z : "UTC";
}

/** The hour of the day, 0–23, that `now` is in `zone`. */
export function hourInZone(now: Date, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: resolveTimeZone(zone),
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  // Some runtimes print midnight as 24 even with h23.
  return Number.isFinite(hour) ? hour % 24 : now.getUTCHours();
}

/** The wall clock of `at` in `zone`, as if it were UTC (for offset arithmetic). */
function wallClockMs(at: number, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  })
    .formatToParts(new Date(at))
    .reduce<Record<string, number>>((acc, p) => (p.type === "literal" ? acc : { ...acc, [p.type]: Number(p.value) }), {});
  return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour! % 24, parts.minute!, parts.second!);
}

/**
 * 11:59:59 PM on the calendar day `at` falls on in `zone` (Adam, 2026-12-02:
 * "everything should close at 11:59:59 in the time zone of the hub, not to
 * the minute and hour of when the process was created"). A process with a
 * duration closes at the end of its last day: `endOfDayIn(start + duration, zone)`.
 * Daylight saving is handled: the day's end is found from the zone's offset
 * at that moment, not the offset now.
 */
export function endOfDayIn(at: Date | number, zone: string): Date {
  const z = resolveTimeZone(zone);
  // Whole seconds: the zone's wall clock is read to the second, so a moment's
  // milliseconds would otherwise leak into the offset (and the result).
  const raw = typeof at === "number" ? at : at.getTime();
  const ms = Math.floor(raw / 1000) * 1000;
  const wall = new Date(wallClockMs(ms, z));
  // Local midnight that starts the next day, as wall-clock-as-UTC.
  const nextMidnightWall = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() + 1);
  // Its real instant: subtract the zone's offset, checked twice so a
  // daylight-saving change between the two moments settles.
  let guess = nextMidnightWall - (wallClockMs(ms, z) - ms);
  guess = nextMidnightWall - (wallClockMs(guess, z) - guess);
  return new Date(guess - 1000);
}
