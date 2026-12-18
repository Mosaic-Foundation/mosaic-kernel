// A roundup's public page (/roundup/:id, and /roundup for the latest): what
// is closing soon, what is new and what was decided, each linking to its
// page; a Share button; and for anyone not yet a member, that joining is
// easy. Admins also see the text to paste and the places to tick off.

import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useApi } from "../../../ui/src/hooks/useApi";
import { request } from "../../../ui/src/services/http";
import { useHub } from "../../../ui/src/config/hub";
import { useAuth } from "../../../ui/src/context/authState";
import { useRequireAuth } from "../../../ui/src/hooks/useRequireAuth";
import AuthModal from "../../../ui/src/components/AuthModal";
import ShareButton from "../../../ui/src/components/ShareButton";
import "./roundup.css";

interface Line {
  title: string;
  label: string;
  url: string;
  closes_at?: string;
}

interface IssueView {
  id: string;
  period: string;
  published_at: string;
  time_zone: string;
  sections: { closing: Line[]; new: Line[]; results: Line[] };
}

interface ShareView {
  text: string;
  places: Array<{ key: string; name: string; url: string | null; shared_at: string | null }>;
}

/** An item's link inside the hub: its path, so the app routes it; another site's address as it is. */
function localPath(url: string): string | null {
  try {
    const u = new URL(url);
    return u.origin === window.location.origin ? `${u.pathname}${u.search}` : null;
  } catch {
    return null;
  }
}

function ItemLink({ line }: { line: Line }) {
  const path = localPath(line.url);
  return path ? <Link to={path}>{line.title}</Link> : <a href={line.url}>{line.title}</a>;
}

function Part({ title, lines, timeZone, testId }: { title: string; lines: Line[]; timeZone: string; testId: string }) {
  if (lines.length === 0) return null;
  const until = (iso: string) => new Intl.DateTimeFormat(undefined, { timeZone, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
  return (
    <section className="roundup-part" data-testid={testId}>
      <h2>{title}</h2>
      <ul className="roundup-list">
        {lines.map((l) => (
          <li key={l.url}>
            <span className="roundup-pill">{l.label}</span> <ItemLink line={l} />
            {l.closes_at && <span className="roundup-until"> until {until(l.closes_at)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function AdminTools({ id }: { id: string }) {
  const share = useApi(`roundup/share/${id}`, () => request<ShareView>("GET", `/admin/roundup/issues/${encodeURIComponent(id)}/share`));
  const [text, setText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState<Record<string, string> | null>(null);
  if (!share.data) return null;
  const s = share.data;
  const value = text ?? s.text;
  const ticks = shared ?? Object.fromEntries(s.places.filter((p) => p.shared_at).map((p) => [p.key, p.shared_at!]));
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // The text is on screen to copy by hand.
    }
  }
  async function tick(key: string, on: boolean) {
    setShared({ ...ticks, ...(on ? { [key]: new Date().toISOString() } : {}) });
    if (!on) setShared(Object.fromEntries(Object.entries(ticks).filter(([k]) => k !== key)));
    try {
      const r = await request<{ shared: Record<string, string> }>("POST", `/admin/roundup/issues/${encodeURIComponent(id)}/shared`, { place: key, shared: on });
      setShared(r.shared);
    } catch {
      void share.reload();
      setShared(null);
    }
  }
  return (
    <aside className="roundup-admin" data-testid="roundup-admin">
      <h2>Share this roundup</h2>
      <p className="form-hint">Only admins see this. Edit the text if you like, copy it, and paste it with the link into each place.</p>
      <textarea className="form-textarea roundup-text" rows={12} value={value} onChange={(e) => setText(e.target.value)} aria-label="Text to paste" />
      <p>
        <button type="button" className="btn-primary btn-sm" onClick={copy} data-testid="roundup-copy">
          {copied ? "Copied" : "Copy text"}
        </button>
      </p>
      {s.places.length > 0 ? (
        <ul className="roundup-places" data-testid="roundup-places">
          {s.places.map((p) => (
            <li key={p.key}>
              <label>
                <input type="checkbox" checked={!!ticks[p.key]} onChange={(e) => void tick(p.key, e.target.checked)} /> {p.name}
              </label>
              {p.url && (
                <>
                  {" "}
                  <a href={p.url} target="_blank" rel="noopener noreferrer">
                    Open
                  </a>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="form-hint">
          Add the Facebook groups and other places you share it to in <Link to="/admin/settings/plugins">Settings, Plugins, Roundup</Link>, and they'll be listed here to tick off.
        </p>
      )}
    </aside>
  );
}

export default function RoundupPage() {
  const { id } = useParams();
  const which = id ?? "latest";
  const hub = useHub();
  const { user, isAdmin } = useAuth();
  const { requireAuth, showAuthModal, closeAuthModal, handleAuthComplete } = useRequireAuth();
  const view = useApi(`roundup/issue/${which}`, () => request<IssueView>("GET", `/roundup/issues/${encodeURIComponent(which)}`));
  const r = view.data;
  return (
    <div className="page roundup-page" data-testid="roundup-page">
      <h1>What's happening on {hub.name}</h1>
      {view.error && (
        <p className="form-error">
          {which === "latest" ? "There's no roundup yet." : "This roundup isn't here."} <Link to="/">See what's on the hub now.</Link>
        </p>
      )}
      {r && (
        <>
          <p className="admin-page-description">{r.period}</p>
          <Part title="Closing soon" lines={r.sections.closing} timeZone={r.time_zone} testId="roundup-closing" />
          <Part title="New" lines={r.sections.new} timeZone={r.time_zone} testId="roundup-new" />
          <Part title="Results" lines={r.sections.results} timeZone={r.time_zone} testId="roundup-results" />
          {!user && (
            <div className="roundup-join" data-testid="roundup-join">
              <p>Not a member yet? Joining is free and takes a minute.</p>
              <button type="button" className="btn-primary" onClick={() => requireAuth(() => undefined)}>
                Join {hub.name}
              </button>
            </div>
          )}
          <ShareButton title={`What's happening on ${hub.name}`} url={`${window.location.origin}/roundup/${r.id}`} />
          {isAdmin && <AdminTools id={r.id} />}
        </>
      )}
      {showAuthModal && <AuthModal onComplete={handleAuthComplete} onDismiss={closeAuthModal} />}
    </div>
  );
}
