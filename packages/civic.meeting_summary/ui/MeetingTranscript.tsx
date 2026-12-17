// The whole meeting, as said (0.4.0, Adam 2026-12-17): the recording's
// captions under the summary, closed until asked for, with a search box that
// lists every moment a phrase was said and opens the recording at that second.

import { useDeferredValue, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "@civic-social/plugin-sdk/ui";
import { getMeetingTranscript, type MeetingTranscript, type TranscriptLine } from "./api";
import { findMatches, searchPhrase } from "../transcriptText";
import { Highlighted } from "./highlight";
import { formatSeconds, youTubeAtTime } from "./time";

/** A new paragraph of the full transcript starts this often, each with its time. */
const PARAGRAPH_SECONDS = 30;

function paragraphsOf(lines: readonly TranscriptLine[]): Array<{ start: number; text: string }> {
  const out: Array<{ start: number; text: string }> = [];
  for (const l of lines) {
    const cur = out[out.length - 1];
    if (cur && l.start - cur.start < PARAGRAPH_SECONDS) cur.text += ` ${l.text}`;
    else out.push({ start: l.start, text: l.text });
  }
  return out;
}

function TimeLink({ videoUrl, seconds }: { videoUrl: string | null; seconds: number }) {
  if (!videoUrl) return <span className="meeting-transcript-time">{formatSeconds(seconds)}</span>;
  return (
    <a
      href={youTubeAtTime(videoUrl, seconds)}
      target="_blank"
      rel="noopener noreferrer"
      className="meeting-block-timestamp meeting-transcript-time"
      aria-label={`Open the recording at ${formatSeconds(seconds)}`}
    >
      {formatSeconds(seconds)}
    </a>
  );
}

export default function MeetingTranscriptSection({
  summaryId,
  initialQuery = "",
  open,
  setOpen,
}: {
  summaryId: string;
  initialQuery?: string;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const deferred = useDeferredValue(query);
  const phrase = searchPhrase(deferred);
  const { data, loading, error } = useApi<MeetingTranscript>(
    open ? `meeting-summary/${summaryId}/transcript` : null,
    () => getMeetingTranscript(summaryId),
  );
  const lines = useMemo(() => data?.segments ?? [], [data]);
  const paragraphs = useMemo(() => paragraphsOf(lines), [lines]);
  const matches = useMemo(() => findMatches(lines, phrase), [lines, phrase]);

  return (
    <section className="meeting-transcript" id="transcript" aria-labelledby="meeting-transcript-title">
      <div className="meeting-transcript-head">
        <h2 id="meeting-transcript-title">Full transcript</h2>
        <button
          type="button"
          className="meeting-chip"
          aria-expanded={open}
          aria-controls="meeting-transcript-body"
          onClick={() => setOpen(!open)}
        >
          {open ? "Hide transcript" : "Show full transcript"}
        </button>
      </div>
      {!open && (
        <p className="meeting-transcript-help">
          Read everything that was said, or search it for a word and jump to that moment in the recording.
        </p>
      )}

      {open && (
        <div id="meeting-transcript-body">
          {loading && <p className="meeting-transcript-help">Loading transcript…</p>}
          {error && <p className="meeting-transcript-help">The transcript could not be loaded. Try again in a moment.</p>}
          {data && data.status === "not_yet" && (
            <p className="meeting-transcript-help">
              This meeting's transcript hasn't been added yet. It usually appears within a few days.
            </p>
          )}
          {data && data.status === "unavailable" && (
            <p className="meeting-transcript-help">This meeting's recording has no captions to show.</p>
          )}
          {data && data.status === "saved" && (
            <>
              <form className="meeting-transcript-search" role="search" onSubmit={(e) => e.preventDefault()}>
                <label htmlFor="meeting-transcript-q">Search this meeting</label>
                <div className="meeting-transcript-search-row">
                  <input
                    id="meeting-transcript-q"
                    type="search"
                    className="form-input"
                    value={query}
                    placeholder="For example: data center"
                    onChange={(e) => setQuery(e.target.value)}
                    autoComplete="off"
                  />
                  <Link
                    className="meeting-transcript-all"
                    to={phrase ? `/meeting-summary/search?q=${encodeURIComponent(query.trim())}` : "/meeting-summary/search"}
                  >
                    Search all meetings
                  </Link>
                </div>
              </form>
              <p className="meeting-transcript-help">
                From the recording's automatic captions, so some words and names may be wrong. Select a time to open the
                recording at that moment.
              </p>

              {phrase ? (
                <>
                  <p className="meeting-transcript-count" role="status">
                    {matches.length === 0
                      ? `Nothing in this meeting matches “${query.trim()}”.`
                      : `${matches.length} ${matches.length === 1 ? "moment mentions" : "moments mention"} “${query.trim()}”.`}
                  </p>
                  <ol className="meeting-transcript-lines">
                    {matches.map((m) => (
                      <li key={m.index} className="meeting-transcript-line">
                        <TimeLink videoUrl={data.video_url} seconds={m.start} />
                        <span className="meeting-transcript-text">
                          <Highlighted text={m.text} phrase={phrase} />
                        </span>
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <div className="meeting-transcript-scroll" tabIndex={0} aria-label="The whole meeting">
                <ol className="meeting-transcript-lines">
                  {paragraphs.map((p) => (
                    <li key={p.start} className="meeting-transcript-line">
                      <TimeLink videoUrl={data.video_url} seconds={p.start} />
                      <span className="meeting-transcript-text">{p.text}</span>
                    </li>
                  ))}
                </ol>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
