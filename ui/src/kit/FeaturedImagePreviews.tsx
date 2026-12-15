import { useState } from "react";
import FeaturedFrame from "./FeaturedFrame";
import { pageFrameRatio, SHARE_RATIO } from "./featuredShape";

/**
 * What a featured image will look like everywhere it shows, before it is
 * saved (Adam, 2026-12-15): on its page on a computer and on a phone, in the
 * feed on a computer and on a phone, and as a link preview. The page views use
 * the page's own frame (FeaturedFrame); the feed and link views crop from the
 * centre at the sizes the feed card (kit/patterns.css .feed-post-image) and
 * the big sites use, so the form never promises what the hub won't show.
 *
 * Before, the picker showed one 16:9 crop that matched none of them: a wide
 * banner lost its sides in the form and its top and bottom on the page.
 */

/** A typical item page column on a computer, and the frame's height cap there (theme.css --featured-image-max-height). */
const DESKTOP_COLUMN_PX = 820;
const DESKTOP_CAP_PX = 360;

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
        <figcaption>On its page, on a computer. The whole image always shows.</figcaption>
      </figure>

      <p className="featured-previews-lead">It also shows here. The small views are cut from the centre.</p>
      <div className="featured-previews-row">
        <figure className="featured-preview featured-preview--phone">
          <FeaturedFrame src={src} alt="" ratio={pageFrameRatio(natural)} />
          <figcaption>On its page, on a phone</figcaption>
        </figure>
        <figure className="featured-preview">
          <span className="featured-crop featured-crop--feed">
            <img src={src} alt="" />
          </span>
          <figcaption>In the feed, on a computer</figcaption>
        </figure>
        <figure className="featured-preview featured-preview--phone">
          <span className="featured-crop featured-crop--feed-phone">
            <img src={src} alt="" />
          </span>
          <figcaption>In the feed, on a phone</figcaption>
        </figure>
        <figure className="featured-preview featured-preview--share">
          <span className="featured-crop featured-crop--share" style={{ aspectRatio: String(SHARE_RATIO) }}>
            <img src={src} alt="" />
          </span>
          <figcaption>When shared on Facebook, Mastodon and others</figcaption>
        </figure>
      </div>
    </div>
  );
}
