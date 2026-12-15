// The shapes of a featured image's frames (kit/FeaturedFrame.tsx).

/** The narrowest an item page's frame gets: a wide image shows at its own shape, a taller one in 16:9. */
export const PAGE_MIN_RATIO = 16 / 9;

/** What a link preview is cut to by Facebook, Mastodon and most others (1200 × 630). */
export const SHARE_RATIO = 1.91;

/**
 * The frame's shape (width ÷ height) for an image of natural shape `natural`
 * on a column `columnPx` wide whose frame is at most `capPx` tall. The frame
 * is never narrower than 16:9 and never taller than the cap; the image is
 * shown whole inside it. `natural` null (not loaded yet) reads as 16:9.
 */
export function pageFrameRatio(natural: number | null, columnPx?: number, capPx?: number): number {
  const shape = natural && Number.isFinite(natural) && natural > 0 ? natural : PAGE_MIN_RATIO;
  const capped = columnPx && capPx ? columnPx / capPx : 0;
  return Math.max(shape, PAGE_MIN_RATIO, capped);
}

/**
 * The feed card's picture on a phone, the card's width across: a wide image at
 * its own shape (a banner edge to edge, no blurred bands), anything taller in
 * 16:9, and never taller than --feed-thumb-size-phone (Adam, 2026-12-15).
 */
export function feedPhoneRatio(natural: number | null): number {
  return pageFrameRatio(natural);
}

/** The feed card's thumbnail on a wide screen: the picture's own shape, between square and 16:9. Square until it loads. */
export function feedThumbRatio(natural: number | null): number {
  if (!natural || !Number.isFinite(natural) || natural <= 0) return 1;
  return Math.min(Math.max(natural, 1), PAGE_MIN_RATIO);
}
