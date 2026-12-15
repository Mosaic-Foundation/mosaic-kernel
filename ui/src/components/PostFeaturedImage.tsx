import { useState } from "react";
import Modal from "./Modal";
import FeaturedFrame from "../kit/FeaturedFrame";
import { pageFrameRatio } from "../kit/featuredShape";
import "./PostFeaturedImage.css";

/**
 * An item's featured image on its page (announcements, vote results,
 * proposals, projects, events). The whole image shows, never cut: a wide image
 * at its own shape, a taller one in a 16:9 frame on a blurred copy of itself,
 * and never taller than --featured-image-max-height, so the title and the
 * first lines still show without scrolling (Adam, 2026-12-15). Tap or click
 * opens it larger in the one Modal.
 *
 * Until the image loads the frame is 16:9, so the page doesn't jump much.
 */

interface Props {
  src: string;
  alt: string;
  testId?: string;
}

export default function PostFeaturedImage({ src, alt, testId }: Props) {
  const [open, setOpen] = useState(false);
  const [natural, setNatural] = useState<number | null>(null);

  return (
    <>
      <button
        type="button"
        className="post-featured-image-button"
        onClick={() => setOpen(true)}
        aria-label="Open image in larger view"
      >
        <FeaturedFrame
          className="post-featured-image-frame"
          src={src}
          alt={alt}
          ratio={pageFrameRatio(natural)}
          onNatural={setNatural}
          lazy
          testId={testId}
        />
      </button>

      {open && (
        <Modal
          title={alt || "Featured image"}
          hideTitle
          closeLabel="Close"
          className="post-featured-image-dialog"
          bodyClassName="post-featured-image-body"
          onClose={() => setOpen(false)}
        >
          <img src={src} alt={alt} className="post-featured-image-dialog-img" />
        </Modal>
      )}
    </>
  );
}
