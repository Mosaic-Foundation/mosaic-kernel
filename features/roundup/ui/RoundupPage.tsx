// A roundup's public page (/roundup/:id, and /roundup for the latest): what
// is closing soon, what is still open, what is new and what was decided, each linking to its
// page; a Share button; and for anyone not yet a member, that joining is
// easy. Admins also see the text to paste and the places to tick off.

import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useApi } from "../../../ui/src/hooks/useApi";
import { API_BASE, request } from "../../../ui/src/services/http";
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
  image_v: number;
  period_words: string;
  time_zone: string;
  sections: { closing: Line[]; open?: Line[]; new: Line[]; results: Line[] };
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

/**
 * A line's pill colour: the hub's colour for that kind of item, as the feed
 * wears it (feed-pill--type-<slug>). Roundups keep a word for what each line
 * is, so the word picks the colour; anything else is the hub's plain colour.
 */
const PILL_SLUGS: Readonly<Record<string, string>> = {
  Vote: "vote",
  "Vote results": "vote",
  Proposal: "proposal",
  Conversation: "conversation",
  "Conversation outcome": "conversation",
  Project: "project",
  "Word cloud": "wordcloud",
  Announcement: "announcement",
  "Meeting summary": "meeting",
};

function Pill({ label }: { label: string }) {
  return <span className={`roundup-pill feed-pill--type-${PILL_SLUGS[label] ?? "generic"}`}>{label}</span>;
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
            <Pill label={l.label} />
            <span className="roundup-item">
              <ItemLink line={l} />
              {l.closes_at && <span className="roundup-until">Until {until(l.closes_at)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AdminTools({ id, imageV }: { id: string; imageV: number }) {
  const image = `${API_BASE}/roundup/issues/${encodeURIComponent(id)}/image.png?v=${imageV}&size=post`;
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
      <h3>Or post it as an image</h3>
      <p className="form-hint">
        This image lists the roundup. Download it, post it as a photo, and put the roundup's link in the post so people can tap through. The roundup's link shows a wide version of it on its own.
      </p>
      <a href={image} target="_blank" rel="noopener noreferrer" className="roundup-image-link">
        <img src={image} alt="This roundup as an image" className="roundup-image" width={1080} height={1350} loading="lazy" />
      </a>
      <p>
        <a href={image} download={`roundup-${id}.png`} className="btn-secondary btn-sm" data-testid="roundup-download-image">
          Download image
        </a>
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
  const words = r?.period_words ?? "this week";
  return (
    <div className="page roundup-page" data-testid="roundup-page">
      <header className="roundup-hero">
        <p className="roundup-eyebrow">
          {hub.name}
          {r ? ` · ${r.period}` : ""}
        </p>
        <h1>What's happening {words}</h1>
        <p className="roundup-sub">Tap anything below to see it and have your say.</p>
      </header>
      {view.error && (
        <p className="form-error">
          {which === "latest" ? "There's no roundup yet." : "This roundup isn't here."} <Link to="/">See what's on the hub now.</Link>
        </p>
      )}
      {r && (
        <>
          <div className="roundup-card">
            <Part title="Closing soon" lines={r.sections.closing} timeZone={r.time_zone} testId="roundup-closing" />
            <Part title="Still open" lines={r.sections.open ?? []} timeZone={r.time_zone} testId="roundup-open" />
            <Part title={`New ${words}`} lines={r.sections.new} timeZone={r.time_zone} testId="roundup-new" />
            <Part title="Results" lines={r.sections.results} timeZone={r.time_zone} testId="roundup-results" />
          </div>
          {!user && (
            <div className="roundup-join" data-testid="roundup-join">
              <p>Not a member yet? Joining is free and takes less than a minute.</p>
              <button type="button" className="btn-primary" onClick={() => requireAuth(() => undefined)}>
                Join {hub.name}
              </button>
            </div>
          )}
          <div className="roundup-share">
            <ShareButton title={`What's happening on ${hub.name}`} url={`${window.location.origin}/roundup/${r.id}`} />
          </div>
          {isAdmin && <AdminTools id={r.id} imageV={r.image_v} />}
        </>
      )}
      {showAuthModal && <AuthModal onComplete={handleAuthComplete} onDismiss={closeAuthModal} />}
    </div>
  );
}
