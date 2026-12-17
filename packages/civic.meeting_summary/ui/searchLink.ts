// The feed filtered to meeting summaries, optionally searched: where "Search all
// meetings" goes (./MeetingFeedSearch.tsx draws the search there).

/** Where the feed filtered to meetings is, searched for `q` ("" for no search). */
export function meetingsSearchLink(q: string): string {
  const params = new URLSearchParams({ type: "meeting_summary" });
  if (q.trim()) params.set("q", q.trim());
  return `/?${params.toString()}`;
}
