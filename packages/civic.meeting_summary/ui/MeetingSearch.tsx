// Search every meeting (0.4.0, Adam 2026-12-17): each published meeting where
// a phrase was said, newest first, with the moments it was said, each opening
// the recording at that second.

import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { absoluteDateOfDay, useApi } from "@civic-social/plugin-sdk/ui";
import { searchMeetings, type MeetingSearchResult } from "./api";
import { searchPhrase } from "../transcriptText";
import { Highlighted } from "./highlight";
import { formatSeconds, youTubeAtTime } from "./time";
import "./MeetingSummary.css";

export default function MeetingSearchPage() {
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  const [draft, setDraft] = useState(q);
  const phrase = searchPhrase(q);
  const { data, loading, error } = useApi<MeetingSearchResult>(
    phrase ? `meeting-summary/search:${phrase}` : null,
    () => searchMeetings(q),
  );

  return (
    <div className="page meeting-summary-page meeting-search-page">
      <header className="meeting-header">
        <p className="meeting-eyebrow">Meeting summaries</p>
        <h1>Search meetings</h1>
        <p className="meeting-meta">
          Find the exact moment something was said in any meeting, from the recordings' automatic captions.
        </p>
      </header>

      <form
        className="meeting-transcript-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const next = draft.trim();
          setParams(next ? { q: next } : {});
        }}
      >
        <label htmlFor="meeting-search-q">Words or a phrase</label>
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
        </div>
      </form>

      {loading && <p className="meeting-transcript-help">Searching…</p>}
      {error && <p className="meeting-transcript-help">The search did not work. Try again in a moment.</p>}
      {data && phrase && (
        <p className="meeting-transcript-count" role="status">
          {data.meetings.length === 0
            ? `No meeting mentions “${q}”.`
            : `${data.meetings.length} ${data.meetings.length === 1 ? "meeting mentions" : "meetings mention"} “${q}”.`}
        </p>
      )}

      {data?.meetings.map((m) => {
        const more = m.match_count - m.matches.length;
        const pageLink = `/meeting-summary/${m.id}?q=${encodeURIComponent(q)}#transcript`;
        return (
          <section key={m.id} className="meeting-search-result">
            <h2 className="meeting-search-result-title">
              <Link to={pageLink}>
                {m.meeting_title} — {absoluteDateOfDay(m.meeting_date)}
              </Link>
            </h2>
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
                <Link to={pageLink}>
                  See {more} more in this meeting
                </Link>
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
