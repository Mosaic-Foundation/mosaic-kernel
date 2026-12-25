// CommunityInputPanel — renders the community comments collected via
// civic.input for a process.
//
// Read-only as of Slice 3.5 for residents. Admins (Slice 11) get inline
// "Hide" controls on each comment plus a "Restore" affordance on
// already-hidden tombstones.
//
// Tombstone semantics: residents see "This comment was removed by a
// moderator..." with a link to /code-of-conduct in place of the body.
// Admins continue to see the original body alongside the tombstone so
// they can audit / reverse the decision.

import { useEffect, useState, useSyncExternalStore } from "react";
import { useApi } from "../hooks/useApi";
import { Link } from "react-router-dom";
import type { CommentPhase, CommunityInput, CommunityInputConfig } from "../services/api";
import Creator from "./Creator";
import RichText from "./RichText";
import Modal from "./Modal";
import {
  adminHideComment,
  adminRestoreComment,
  getInputs,
} from "../services/api";
import { useAuth } from "../context/authState";
import { useAction } from "../hooks/useAction";
import { useRequireAuth } from "../hooks/useRequireAuth";
import AuthModal from "./AuthModal";
import { commentsOpen, onCommentsOpenChange, onInputAdded } from "../services/inputEvents";
import ReplyForm from "./ReplyForm";
import { useHub } from "../config/hub";

interface Props {
  processId: string;
  config?: CommunityInputConfig;
}

function formatRelativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

/** Replies shown under a comment before "Show N more replies" (2026-12-24). */
const REPLIES_SHOWN = 2;

const REASON_CHIPS = [
  "Personal attack",
  "Harassment",
  "Doxxing",
  "Spam",
  "Other",
] as const;

export default function CommunityInputPanel({ processId, config }: Props) {
  const hub = useHub();
  const { isAdmin } = useAuth();
  // Silent when it fails (inputs are non-critical); read again when the tab is
  // back in view (a second tab catches up).
  const { data, setData } = useApi<CommunityInput[]>(`process/${processId}/inputs`, () => getInputs(processId), {
    refreshOnVisible: true,
  });
  const inputs = data ?? [];
  const setInputs = (update: (prev: CommunityInput[]) => CommunityInput[]) => setData((prev) => update(prev ?? []));
  // The hide modal is keyed off comment ID — null means "no modal open".
  const [hideModalFor, setHideModalFor] = useState<string | null>(null);
  const [hideReason, setHideReason] = useState("");
  // Hide and restore share one runner: only one moderation call at a time.
  const action = useAction("That didn't go through. Please try again.");
  const submitting = action.busy;
  const error = action.error;
  const setError = action.setError;

  // A comment posted on this page shows at once, from the server's answer.
  useEffect(
    () =>
      onInputAdded(processId, (input) =>
        setData((prev = []) => (prev.some((c) => c.id === input.id) ? prev.map((c) => (c.id === input.id ? input : c)) : [...prev, input])),
      ),
    [processId, setData],
  );

  // Reply is offered while the page takes comments on this item: its
  // comment form is on the page (inputEvents.markCommentsOpen).
  const open = useSyncExternalStore(onCommentsOpenChange, () => commentsOpen(processId));
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [expandedFor, setExpandedFor] = useState<Set<string>>(() => new Set());
  const { requireAuth, showAuthModal, closeAuthModal, handleAuthComplete } = useRequireAuth();
  const startReply = (commentId: string) => requireAuth(() => setReplyingTo(commentId));

  // Which phases this panel shows. Default: everything but creator updates,
  // which a page lists in its own section (projects) — so a plain comments
  // panel never has to know updates exist. The phase picks the top-level
  // comments; each one's replies come with it, whatever their own phase (a
  // reply to a project update is a comment, and shows under the update).
  const phases = config?.phases;
  const tops = inputs.filter((i) =>
    !i.reply_to &&
    (phases ? phases.includes((i.phase ?? "comment") as CommentPhase) : i.phase !== "update"),
  );
  const topIds = new Set(tops.map((t) => t.id));
  const repliesTo = new Map<string, CommunityInput[]>();
  for (const i of inputs) {
    if (!i.reply_to || !topIds.has(i.reply_to)) continue;
    const list = repliesTo.get(i.reply_to) ?? [];
    list.push(i);
    repliesTo.set(i.reply_to, list);
  }
  for (const list of repliesTo.values()) list.sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));
  const shown = [...tops, ...[...repliesTo.values()].flat()];
  const heading = config?.heading ?? "Community comments";
  const noun = config?.noun ?? "comment";

  // Visible-to-residents comments include hidden ones (so the tombstone
  // takes the slot). The empty-list short-circuit must consider all of
  // them — and a page can ask for an empty state instead of nothing.
  if (tops.length === 0) {
    if (!config?.emptyText) return null;
    return (
      <div className="community-input-panel">
        <h3>{heading}</h3>
        <p className="empty-state-inline">{config.emptyText}</p>
      </div>
    );
  }

  const label =
    config?.label ??
    "Shared alongside the votes. Does not affect vote results.";

  async function handleHideSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!hideModalFor) return;
    if (hideReason.trim().length === 0) {
      setError("Please choose or enter a reason.");
      return;
    }
    await action.run(
      async () => {
        const updated = await adminHideComment(hideModalFor, hideReason.trim());
        setInputs((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        setHideModalFor(null);
        setHideReason("");
      },
      { onError: (err) => (err instanceof Error && err.message ? undefined : "Could not hide comment") },
    );
  }

  async function handleRestore(commentId: string) {
    await action.run(
      async () => {
        const updated = await adminRestoreComment(commentId);
        setInputs((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      },
      { onError: (err) => (err instanceof Error && err.message ? undefined : "Could not restore") },
    );
  }

  // One comment or reply: its body (or the tombstone), the admin's view of a
  // hidden one, and the byline with Reply and the admin's Hide.
  function renderComment(input: CommunityInput, onReply?: () => void, replyCount = 0) {
    const hidden = !!input.moderation?.hidden;
    return (
            <div
              className={`input-item${hidden ? " input-item-hidden" : ""}${input.reply_to ? " input-item-reply" : ""}${input.author_is_creator && !hidden ? " input-item-by-author" : ""}`}
            >
              {hidden ? (
                <p className="input-tombstone">
                  This comment was removed by a moderator for violating the{" "}
                  <Link to="/code-of-conduct">Code of Conduct</Link>.
                </p>
              ) : config?.richText && !input.reply_to ? (
                <RichText className="input-body" text={input.body} />
              ) : (
                <p className="input-body">{input.body}</p>
              )}

              {/* Admin-only: when hidden, show the original body next
                  to the tombstone with a "Hidden · <reason>" label and
                  a Restore button. When visible, show a "Hide" button
                  inline with the meta line. */}
              {isAdmin && hidden && (
                <div className="input-admin-shadow">
                  <p className="input-body input-body-shadow">{input.body}</p>
                  <p className="input-admin-meta">
                    <strong>Hidden</strong>
                    {input.moderation?.reason && (
                      <> · {input.moderation.reason}</>
                    )}
                    {input.moderation?.hidden_by && (
                      <> · by {input.moderation.hidden_by}</>
                    )}
                  </p>
                  <button
                    type="button"
                    className="input-admin-button"
                    onClick={() => handleRestore(input.id)}
                    disabled={submitting}
                    aria-busy={submitting}
                  >
                    {submitting ? "Restoring…" : "Restore"}
                  </button>
                </div>
              )}

              <div className="input-meta-row">
              <span className="input-meta">
                {/* Byline goes through <Creator> like every other surface,
                    so the Admin badge and the office pill stay identical
                    here and on proposals / projects / announcements. An
                    anonymous comment renders the bare word "Anonymous" —
                    no name, no badges: the server already nulls the
                    author fields, and passing them anyway would be one
                    edit away from piercing anonymity. */}
                {input.is_anonymous ? (
                  "Anonymous"
                ) : (
                  <Creator
                    name={input.author_name || hub.person_label}
                    isAdmin={input.author_is_admin}
                    officialType={input.author_official_type}
                    officialTitle={input.author_official_title}
                    isItemAuthor={input.author_is_creator}
                  />
                )}{" "}
                {/* Moderation accountability: admins can see who posted
                    an anonymous comment; residents never can. */}
                {isAdmin && input.is_anonymous && input.author_id && (
                  <span className="input-admin-meta"> ({input.author_id})</span>
                )}
                &middot; {formatRelativeTime(input.submitted_at)}
                {isAdmin && !hidden && (
                  <>
                    {" · "}
                    <button
                      type="button"
                      className="input-admin-link"
                      onClick={() => {
                        setHideModalFor(input.id);
                        setHideReason("");
                        setError(null);
                      }}
                    >
                      Hide for Code of Conduct violation
                    </button>
                  </>
                )}
              </span>
              {/* Reply as a speech-bubble icon with the reply count beside
                  it, at the right end of the byline (Adam, 2026-12-24: the word "Reply" looked plain). No
                  like button: Adam doesn't want likes ranking comments. The
                  button keeps its name for screen readers in aria-label. */}
              {onReply && (
                  <button
                    type="button"
                    className="input-reply-btn"
                    onClick={onReply}
                    aria-label={
                      replyCount > 0
                        ? `Reply (${replyCount} ${replyCount === 1 ? "reply" : "replies"})`
                        : "Reply"
                    }
                    title="Reply"
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      focusable="false"
                    >
                      <path d="M21 11.5a8.4 8.4 0 0 1-9 8.3 9 9 0 0 1-3.9-.9L3 20l1.2-4.1A8 8 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3.2a8.4 8.4 0 0 1 9 8.3z" />
                    </svg>
                    {replyCount > 0 && <span className="input-reply-count">{replyCount}</span>}
                  </button>
              )}
              </div>
            </div>
    );
  }

  return (
    <div className="community-input-panel">
      {showAuthModal && <AuthModal onComplete={handleAuthComplete} onDismiss={closeAuthModal} />}
      <h3>{heading}</h3>
      {label && <p className="input-label">{label}</p>}

      <div className="input-list">
        <p className="input-count">
          {tops.length} {noun}{tops.length !== 1 ? "s" : ""}
          {shown.length > tops.length && (
            <>
              {" · "}
              {shown.length - tops.length} {shown.length - tops.length === 1 ? "reply" : "replies"}
            </>
          )}
        </p>
        {error && <p className="form-error">{error}</p>}
        {tops.map((input, idx) => {
          const prevPhase = idx > 0 ? tops[idx - 1].phase : null;
          const showPhaseDivider =
            input.phase === "proposal" &&
            prevPhase === "vote";
          const replies = repliesTo.get(input.id) ?? [];
          const expanded = expandedFor.has(input.id) || replies.length <= REPLIES_SHOWN;
          const visibleReplies = expanded ? replies : replies.slice(0, REPLIES_SHOWN);
          const canReply = open && !input.moderation?.hidden;
          return (
            <div key={input.id}>
            {showPhaseDivider && (
              <p className="input-phase-divider">Carried over from the proposal</p>
            )}
            {renderComment(input, canReply ? () => startReply(input.id) : undefined, replies.length)}
            {(replies.length > 0 || replyingTo === input.id) && (
              <div className="input-replies" aria-label="Replies">
                {visibleReplies.map((reply) => (
                  <div key={reply.id}>
                    {renderComment(reply, canReply ? () => startReply(input.id) : undefined)}
                  </div>
                ))}
                {!expanded && (
                  <button
                    type="button"
                    className="input-admin-link input-replies-more"
                    onClick={() => setExpandedFor((prev) => new Set(prev).add(input.id))}
                  >
                    Show {replies.length - REPLIES_SHOWN} more{" "}
                    {replies.length - REPLIES_SHOWN === 1 ? "reply" : "replies"}
                  </button>
                )}
                {replyingTo === input.id && (
                  <ReplyForm
                    processId={processId}
                    replyTo={input.id}
                    onDone={(posted) => {
                      setReplyingTo(null);
                      if (posted) setExpandedFor((prev) => new Set(prev).add(input.id));
                    }}
                  />
                )}
              </div>
            )}
            </div>
          );
        })}
      </div>

      {hideModalFor && (
        <Modal
          title="Hide this comment?"
          titleClassName="auth-title"
          className="moderation-modal"
          onClose={() => setHideModalFor(null)}
          dismissible={!submitting}
        >
          <form onSubmit={handleHideSubmit}>
            <p className="auth-description">
              The reason is stored in the moderation audit log and is
              not shown to the public. Everyone else sees a tombstone linking
              to the Code of Conduct.
            </p>

            <div className="moderation-chips" role="list">
              {REASON_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  role="listitem"
                  className={`moderation-chip${hideReason === chip ? " is-active" : ""}`}
                  onClick={() => setHideReason(chip)}
                  disabled={submitting}
                >
                  {chip}
                </button>
              ))}
            </div>

            <label className="form-field">
              <span className="form-label">Reason (required)</span>
              <textarea
                className="form-input"
                value={hideReason}
                onChange={(e) => setHideReason(e.target.value)}
                maxLength={500}
                rows={3}
                disabled={submitting}
                placeholder="Brief description of the violation"
              />
            </label>

            {error && <p className="form-error">{error}</p>}

            <div className="moderation-modal-actions">
              <button
                type="submit"
                className="auth-continue-button"
                disabled={submitting || hideReason.trim().length === 0}
                aria-busy={submitting}
              >
                {submitting ? "Hiding…" : "Hide comment"}
              </button>
              <button
                type="button"
                className="auth-back-link"
                onClick={() => setHideModalFor(null)}
                disabled={submitting}
              >
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
