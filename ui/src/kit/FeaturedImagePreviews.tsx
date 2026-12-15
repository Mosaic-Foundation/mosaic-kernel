import { useState } from "react";
import FeaturedFrame from "./FeaturedFrame";
import type { CSSProperties } from "react";
import { feedThumbRatio, pageFrameRatio, SHARE_RATIO } from "./featuredShape";

/**
 * What a featured image will look like everywhere it shows, before it is
 * saved (Adam, 2026-12-15): on its page on a computer and on a phone, in the
 * feed on a computer and on a phone, and as a link preview. Every view on the
 * hub uses the same frame (FeaturedFrame, and the feed card's thumbnail in
 * kit/patterns.css): the whole image, never cut, on a blurred copy of itself.
 * The link preview is the one place the hub doesn't draw: Facebook, Mastodon
 * and the rest trim the image to their own shape, and the preview shows that.
 *
 * Before, the picker showed one 16:9 crop that matched none of them: a wide
 * banner lost its sides in the form and its top and bottom on the page.
 */

/** A typical item page column on a computer, and the frame's height cap there (theme.css --featured-image-max-height). */
const DESKTOP_COLUMN_PX = 820;
const DESKTOP_CAP_PX = 360;
/** The feed card's thumbnail on a phone: the column's width by --feed-thumb-size-phone (20rem × 11.25rem). */
const PHONE_FEED_RATIO = 20 / 11.25;

interface Props {
  src: string;
  alt: string;
  /** A class for the page view's image (the kit's upload names its preview). */
  imgClassName?: string;
}

export default function FeaturedImagePreviews({ src, alt, imgClassName }: Props) {
  // The image's own shape, kept with the address it was measured from so a
  // replaced image starts again at 16:9 until it loads.
  const [measured, setMeasured] = useState<{ src: string; ratio: number } | null>(null);
  const natural = measured?.src === src ? measured.ratio : null;
  const setNatural = (ratio: number) => setMeasured({ src, ratio });

  return (
    <div className="featured-previews" aria-label="How your image will look">
      <figure className="featured-preview featured-preview--page">
        <FeaturedFrame src={src} alt={alt} ratio={pageFrameRatio(natural, DESKTOP_COLUMN_PX, DESKTOP_CAP_PX)} onNatural={setNatural} imgClassName={imgClassName} />
        <figcaption>Its page, on a computer</figcaption>
      </figure>

      <div className="featured-previews-row">
        <figure className="featured-preview featured-preview--phone">
          <FeaturedFrame src={src} alt="" ratio={pageFrameRatio(natural)} />
          <figcaption>Its page, on a phone</figcaption>
        </figure>
        <figure className="featured-preview featured-preview--feed" style={{ "--feed-thumb-ratio": String(feedThumbRatio(natural)) } as CSSProperties}>
          <FeaturedFrame src={src} alt="" ratio={feedThumbRatio(natural)} />
          <figcaption>The feed, on a computer</figcaption>
        </figure>
        <figure className="featured-preview featured-preview--phone">
          <FeaturedFrame src={src} alt="" ratio={PHONE_FEED_RATIO} />
          <figcaption>The feed, on a phone</figcaption>
        </figure>
      </div>

      <figure className="featured-preview featured-preview--share">
        <span className="featured-crop" style={{ aspectRatio: String(SHARE_RATIO) }}>
          <img src={src} alt="" />
        </span>
        <figcaption>Shared on Facebook or Mastodon. Those sites trim the edges to their own shape.</figcaption>
      </figure>
    </div>
  );
}
