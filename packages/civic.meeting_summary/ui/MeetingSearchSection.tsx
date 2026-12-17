// "Said in meetings" on the hub's Search page (Meeting summaries 0.4.0, Adam
// 2026-12-17): the published meetings where the searched phrase was said,
// a few moments each with their times, and a link to all of them. Drawn
// through the kernel's search-results slot (contributes.searchResults), so
// the Search plugin names no meeting code. Nothing when nothing matches.

import { Link } from "react-router-dom";
import { absoluteDateOfDay, useApi } from "@civic-social/plugin-sdk/ui";
import { searchMeetings, type MeetingSearchResult } from "./api";
import { searchPhrase } from "../transcriptText";
import { Highlighted } from "./highlight";
import { meetingsSearchLink } from "./searchLink";
import { formatSeconds, youTubeAtTime } from "./time";
import "./MeetingSummary.css";

/** Meetings and moments shown here; the rest are a click away. */
const SHOW_MEETINGS = 3;
const SHOW_MOMENTS = 3;

export default function MeetingSearchSection({ query }: { query: string }) {
  const phrase = searchPhrase(query);
  const { data } = useApi<MeetingSearchResult>(
    phrase ? `meeting-summary/search:${phrase}` : null,
    () => searchMeetings(query),
  );
  if (!phrase || !data || data.meetings.length === 0) return null;
  const allLink = meetingsSearchLink(query);
  const moments = data.meetings.reduce((n, m) => n + m.match_count, 0);

  return (
    <section className="meeting-search-section" aria-labelledby="meeting-search-section-title">
      <h2 id="meeting-search-section-title" className="meeting-search-section-title">
        Said in meetings
      </h2>
      <p className="meeting-transcript-help">
        {moments} {moments === 1 ? "moment" : "moments"} in {data.meetings.length}{" "}
        {data.meetings.length === 1 ? "meeting" : "meetings"}, from the recordings' automatic captions. Select a time to
        open the recording there.
      </p>
      {data.meetings.slice(0, SHOW_MEETINGS).map((m) => (
        <div key={m.id} className="meeting-search-section-meeting">
          <h3 className="meeting-search-section-meeting-title">
            <Link to={`/meeting-summary/${m.id}?q=${encodeURIComponent(query)}#transcript`}>
              {m.meeting_title} — {absoluteDateOfDay(m.meeting_date)}
            </Link>
          </h3>
          <ol className="meeting-transcript-lines">
            {m.matches.slice(0, SHOW_MOMENTS).map((x) => (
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
        </div>
      ))}
      <p className="meeting-transcript-help">
        <Link to={allLink}>See every moment in every meeting</Link>
      </p>
    </section>
  );
}
