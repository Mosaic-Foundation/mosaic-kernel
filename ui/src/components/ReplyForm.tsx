// The small form under a comment for answering it (2026-12-24). Same server
// path, word list, limit, anonymity setting and admin hide as a comment; the
// reply lands under its top-level comment through the panel's own listener.

import { useEffect, useRef, useState } from "react";
import { submitInput } from "../services/api";
import { announceInput } from "../services/inputEvents";
import { useAction } from "../hooks/useAction";
import { useCommentIdentityMode } from "../hooks/useCommentIdentityMode";

const REPLY_MAX = 500;

interface Props {
  /** The page's item: a reply posts there, like a comment. */
  processId: string;
  /** The top-level comment it answers. */
  replyTo: string;
  /** Called after posting (true) or on Cancel (false). */
  onDone: (posted: boolean) => void;
}

export default function ReplyForm({ processId, replyTo, onDone }: Props) {
  const [body, setBody] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const action = useAction("Your reply didn't go through. Please try again.");
  const identityMode = useCommentIdentityMode();
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus(), []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (body.trim().length === 0) return;
    const input = await action.run(() =>
      submitInput(
        processId,
        body.trim(),
        identityMode === "anonymous_only" || anonymous,
        undefined,
        replyTo,
      ),
    );
    if (!input) return;
    announceInput(processId, input);
    onDone(true);
  }

  return (
    <form className="input-reply-form" onSubmit={handleSubmit}>
      <textarea
        ref={box}
        className="vote-comment-textarea"
        value={body}
        onChange={(e) => setBody(e.target.value.slice(0, REPLY_MAX))}
        placeholder="Write a reply"
        aria-label="Write a reply"
        rows={2}
        maxLength={REPLY_MAX}
        disabled={action.busy}
      />
      {identityMode === "anonymous_optional" && body.trim().length > 0 && (
        <label className="auth-checkbox-label comment-anonymous-toggle">
          <input
            type="checkbox"
            checked={anonymous}
            onChange={(e) => setAnonymous(e.target.checked)}
            disabled={action.busy}
          />
          <span>Post my reply anonymously</span>
        </label>
      )}
      <div className="proposal-comment-form-footer">
        <span className="vote-comment-counter">
          {body.length} / {REPLY_MAX}
        </span>
        <span className="input-reply-actions">
          <button type="button" className="input-admin-link" onClick={() => onDone(false)} disabled={action.busy}>
            Cancel
          </button>
          <button type="submit" className="endorse-button" disabled={action.busy || body.trim().length === 0}>
            {action.busy ? "Posting..." : "Reply"}
          </button>
        </span>
      </div>
      {action.error && <p className="form-error">{action.error}</p>}
    </form>
  );
}
