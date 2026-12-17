// Search every meeting, above the feed while it is filtered to meeting
// summaries (Meeting summaries 0.4.0; Adam 2026-12-17: one search, no page of
// its own). The feed below is the list of meetings; this finds the moment a
// phrase was said in any of them, each time opening the recording there.
// The phrase lives in the address (?q=), so a link from site-wide search or
// from a transcript opens it already searched.

import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { absoluteDateOfDay, useApi } from "@civic-social/plugin-sdk/ui";
import { searchMeetings, type MeetingSearchResult } from "./api";
import { searchPhrase } from "../transcriptText";
import { Highlighted } from "./highlight";
import { formatSeconds, youTubeAtTime } from "./time";
import "./MeetingSummary.css";


export default function MeetingFeedSearch() {
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  const [draft, setDraft] = useState(q);
  useEffect(() => setDraft(q), [q]);
  const phrase = searchPhrase(q);
  const { data, loading, error } = useApi<MeetingSearchResult>(
    phrase ? `meeting-summary/search:${phrase}` : null,
    () => searchMeetings(q),
  );

  function setQuery(next: string) {
    const updated = new URLSearchParams(params);
    if (next.trim()) updated.set("q", next.trim());
    else updated.delete("q");
    setParams(updated, { replace: true });
  }

  return (
    <section className="meeting-feed-search" aria-label="Search meetings">
      <form
        className="meeting-transcript-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(draft);
        }}
      >
        <label htmlFor="meeting-search-q">Search what was said in every meeting</label>
        <div className="meeting-transcript-search-row">
          <input
            id="meeting-search-q"
            type="search"
            className="form-input"
            value={draft}
            placeholder="For example: data center"
            onChange={(e) => setDraft(e.target.value)}
            autoComplete="off"
          />
          <button type="submit" className="btn-primary">
            Search
          </button>
          {q && (
            <button type="button" className="meeting-chip" onClick={() => setQuery("")}>
              Clear
            </button>
          )}
        </div>
      </form>

      {loading && <p className="meeting-transcript-help">Searching…</p>}
      {error && <p className="meeting-transcript-help">The search did not work. Try again in a moment.</p>}
      {data && phrase && (
        <>
          <p className="meeting-transcript-count" role="status">
            {data.meetings.length === 0
              ? `No meeting mentions “${q}”.`
              : `${data.meetings.length} ${data.meetings.length === 1 ? "meeting mentions" : "meetings mention"} “${q}”.`}
          </p>
          {data.meetings.length > 0 && (
            <p className="meeting-transcript-help">
              From the recordings' automatic captions, so some words and names may be wrong. Select a time to open the
              recording at that moment.
            </p>
          )}
        </>
      )}

      {data?.meetings.map((m) => {
        const more = m.match_count - m.matches.length;
        const pageLink = `/meeting-summary/${m.id}?q=${encodeURIComponent(q)}#transcript`;
        return (
          <div key={m.id} className="meeting-search-result">
            <h3 className="meeting-search-result-title">
              <Link to={pageLink}>
                {m.meeting_title} — {absoluteDateOfDay(m.meeting_date)}
              </Link>
            </h3>
            <p className="meeting-transcript-help">
              {m.match_count} {m.match_count === 1 ? "moment" : "moments"}
            </p>
            <ol className="meeting-transcript-lines">
              {m.matches.map((x) => (
                <li key={x.start + x.text} className="meeting-transcript-line">
                  <a
                    href={youTubeAtTime(m.video_url, x.start)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="meeting-block-timestamp meeting-transcript-time"
                    aria-label={`Open the recording at ${formatSeconds(x.start)}`}
                  >
                    {formatSeconds(x.start)}
                  </a>
                  <span className="meeting-transcript-text">
                    <Highlighted text={x.text} phrase={phrase} />
                  </span>
                </li>
              ))}
            </ol>
            {more > 0 && (
              <p className="meeting-transcript-help">
                <Link to={pageLink}>See {more} more in this meeting</Link>
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}
