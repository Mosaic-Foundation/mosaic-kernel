import type { CSSProperties } from "react";

/**
 * One frame for a featured image, used on every item page and by the image
 * picker's previews, so what the form shows and what the page shows are drawn
 * by the same piece (Adam, 2026-12-15: "the main thing is showing people, when
 * they're creating these images, what it's actually gonna look like").
 *
 * The whole image is always shown, never cut: a soft, blurred copy of the
 * image fills any space the image itself doesn't (a tall photo in a wide
 * frame). Before, pages cropped from the centre to 16:9 or to 320px tall, so a
 * banner lost its words or its border lines.
 */

interface Props {
  src: string;
  alt: string;
  /** The frame's shape, width ÷ height. */
  ratio: number;
  className?: string;
  /** Told the image's own shape once it loads. */
  onNatural?: (ratio: number) => void;
  lazy?: boolean;
  testId?: string;
  imgClassName?: string;
}

export default function FeaturedFrame({ src, alt, ratio, className, onNatural, lazy, testId, imgClassName }: Props) {
  return (
    <span className={className ? `featured-frame ${className}` : "featured-frame"} style={{ aspectRatio: String(ratio) } as CSSProperties}>
      <img className="featured-frame-fill" src={src} alt="" aria-hidden="true" loading={lazy ? "lazy" : undefined} decoding="async" />
      <img
        className={imgClassName ? `featured-frame-img ${imgClassName}` : "featured-frame-img"}
        src={src}
        alt={alt}
        data-testid={testId}
        loading={lazy ? "lazy" : undefined}
        decoding="async"
        onLoad={(e) => {
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
          if (w > 0 && h > 0) onNatural?.(w / h);
        }}
      />
    </span>
  );
}
