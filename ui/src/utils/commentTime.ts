// When a comment was posted, for its byline (Adam, 2026-12-24: "just now" is
// fine at first, but past a point people want a real time and date). Read
// in the reader's own time zone.
//   under a minute    "just now"
//   under an hour     "12m ago"
//   earlier today     "3:42 PM"
//   yesterday         "Yesterday 3:42 PM"
//   this year         "Dec 20, 3:42 PM"
//   an earlier year   "Dec 20, 2025"

export function commentTime(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const daysAgo = Math.round((day(now) - day(at)) / 86400000);
  if (daysAgo <= 0) return time;
  if (daysAgo === 1) return `Yesterday ${time}`;
  const date = at.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (at.getFullYear() === now.getFullYear()) return `${date}, ${time}`;
  return `${date}, ${at.getFullYear()}`;
}

/** The full date and time, for the byline's tooltip. */
export function commentTimeFull(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { dateStyle: "full", timeStyle: "short" });
}
