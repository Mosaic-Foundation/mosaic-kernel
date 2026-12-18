// The Roundup panel's status line on the Plugins page: the latest roundup,
// with a link to it, and Make one now.

import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../../../ui/src/hooks/useApi";
import { request } from "../../../ui/src/services/http";
import "./roundup.css";

interface Status {
  count: number;
  latest: { id: string; url: string; published_at: string; counts: string } | null;
  places: number;
}

export default function RoundupStatus({ on }: { on: boolean }) {
  const status = useApi(on ? "roundup/status" : null, () => request<Status>("GET", "/admin/roundup"));
  const [running, setRunning] = useState(false);
  const [ran, setRan] = useState<{ text: string; url?: string } | null>(null);
  if (!on) return <p className="form-hint">Once it's on and saved, the latest roundup shows here, with a button to make one now.</p>;
  if (status.error) return <p className="form-hint">Save to switch it on; the latest roundup shows here after.</p>;
  if (!status.data) return null;
  const s = status.data;
  async function makeNow() {
    setRunning(true);
    setRan(null);
    try {
      const r = await request<{ made: boolean; url?: string }>("POST", "/admin/roundup/run");
      setRan(r.made ? { text: "Done.", url: r.url } : { text: "Nothing to list yet: nothing is closing soon, new or decided since the last roundup." });
      void status.reload();
    } catch (err) {
      setRan({ text: err instanceof Error ? err.message : "It couldn't run just now." });
    } finally {
      setRunning(false);
    }
  }
  return (
    <div className="roundup-status" data-testid="roundup-status">
      {s.latest ? (
        <p>
          Latest: <Link to={s.latest.url}>{new Date(s.latest.published_at).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</Link>
          {s.latest.counts ? ` (${s.latest.counts})` : ""}.{" "}
          <span className="form-hint">Open it to copy the text and tick off where you've shared it.</span>
        </p>
      ) : (
        <p className="form-hint">No roundup yet. The first one comes on its day, or make one now to see how it looks.</p>
      )}
      <p>
        <button type="button" className="btn-secondary btn-sm" onClick={makeNow} disabled={running} data-testid="roundup-make-now">
          {running ? "Making…" : "Make one now"}
        </button>{" "}
        <span className="form-hint" role="status">
          {ran ? (
            <>
              {ran.text} {ran.url && <Link to={ran.url}>See it</Link>}
            </>
          ) : (
            "Makes today's roundup now, without the email. Making it again today replaces it."
          )}
        </span>
      </p>
    </div>
  );
}
