// A proposal's featured image on its page (Adam, 2026-12-09): shown to
// everyone when it has one. Its author chooses it while writing the proposal,
// or adds, changes or removes it here later; an admin may only remove one
// (moderation), never choose another (Adam, 2026-12-11).
// The words stay as people supported them, so the image is the only thing
// that changes here. The picker and the enlarged view are the hub's shared
// ones (as announcements and projects use).

import { useState } from "react";
import { Button, Fieldset, Note, PostFeaturedImage, PostImagePicker } from "@civic-social/plugin-sdk/ui";
import "./Propose.css";
import { setProposalImage, uploadProposalImage, type CivicProposalDetail, type ProposalImage } from "./api";

interface Props {
  proposal: CivicProposalDetail;
  /** The reader wrote it: they may add, change or remove the image. */
  canChange: boolean;
  /** The reader is an admin: they may remove an image (only). */
  canRemove: boolean;
  onView(view: CivicProposalDetail | null): void;
}

export default function ProposalPicture({ proposal, canChange, canRemove, onView }: Props) {
  const image = proposal.image ?? null;
  const [editing, setEditing] = useState(false);
  const [working, setWorking] = useState<ProposalImage | null>(image);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open() {
    setWorking(image);
    setError(null);
    setEditing(true);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const answer = await setProposalImage(proposal.id, working?.url ? { url: working.url, alt: working.alt ?? "" } : null);
      onView(answer.view);
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The image couldn't be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!window.confirm("Remove this proposal's featured image? Its author can add one again.")) return;
    setSaving(true);
    setError(null);
    try {
      const answer = await setProposalImage(proposal.id, null);
      onView(answer.view);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The image couldn't be removed. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const unchanged = (working?.url ?? null) === (image?.url ?? null) && (working?.alt ?? "") === (image?.alt ?? "");

  return (
    <>
      {image && !editing && <PostFeaturedImage src={image.url} alt={image.alt} />}

      {canChange && !editing && (
        <p className="proposal-picture-change">
          <Button size="sm" onClick={open}>
            {image ? "Change featured image" : "Add featured image"}
          </Button>
        </p>
      )}

      {!canChange && canRemove && image && (
        <p className="proposal-picture-change">
          <Button size="sm" variant="danger" onClick={() => void remove()} disabled={saving} aria-busy={saving}>
            {saving ? "Removing..." : "Remove featured image"}
          </Button>
          {error && <span className="form-error"> {error}</span>}
        </p>
      )}

      {canChange && editing && (
        <Fieldset legend="Featured image" className="proposal-picture-editor">
          <Note>An image helps people see what you mean. Your words stay as they are.</Note>
          <PostImagePicker
            imageUrl={working?.url ?? null}
            imageAlt={working?.alt ?? null}
            onChange={(next) => setWorking(next.image_url ? { url: next.image_url, alt: next.image_alt ?? "" } : null)}
            disabled={saving}
            uploadFn={uploadProposalImage}
            addLabel="Choose an image"
          />
          {error && <p className="form-error">{error}</p>}
          <div className="proposal-picture-actions">
            <Button variant="primary" onClick={() => void save()} disabled={saving || unchanged} aria-busy={saving}>
              {saving ? "Saving..." : "Save image"}
            </Button>
            <Button onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </Button>
          </div>
        </Fieldset>
      )}
    </>
  );
}
