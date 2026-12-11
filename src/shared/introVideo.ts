// The hub's intro video (copy.intro_video, Adam 2026-12-10): a YouTube or
// Vimeo address an admin pastes in Hub settings → Copy & pages. Shared by the
// settings write (which refuses anything this cannot read) and the UI (which
// draws the embed from what it returns, never from the pasted address).
//
// Privacy: YouTube plays from youtube-nocookie.com, Vimeo with dnt=1. Those
// two origins are the only frames the hub's CSP allows (securityHeaders.ts),
// so a value that is not one of them could not play anyway.
//
// Unlisted is fine: a YouTube id is enough to play an unlisted video, and an
// unlisted Vimeo video carries its hash ("vimeo.com/123/abc", "?h=abc"),
// which is kept.

export type IntroVideo = {
  provider: "youtube" | "vimeo";
  id: string;
  /** Vimeo's unlisted hash, when the address had one. */
  hash?: string;
};

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{1,12}$/;
const VIMEO_HASH = /^[A-Za-z0-9]{1,40}$/;

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

/** The video an address names, or null when it is not a YouTube or Vimeo video address. */
export function parseIntroVideo(raw: string): IntroVideo | null {
  const v = raw.trim();
  if (!v) return null;
  let u: URL;
  try {
    // A pasted "youtu.be/abc" without a scheme is still meant.
    u = new URL(/^[a-z]+:\/\//i.test(v) ? v : `https://${v}`);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);

  if (host === "youtu.be") {
    return youtube(parts[0]);
  }
  if (YOUTUBE_HOSTS.has(host)) {
    if (parts[0] === "watch") return youtube(u.searchParams.get("v"));
    if (["embed", "shorts", "live", "v"].includes(parts[0] ?? "")) return youtube(parts[1]);
    return null;
  }

  if (host === "player.vimeo.com") {
    if (parts[0] !== "video") return null;
    return vimeo(parts[1], u.searchParams.get("h"));
  }
  if (host === "vimeo.com" || host === "www.vimeo.com") {
    // vimeo.com/123, vimeo.com/123/abcdef (unlisted), and the longer forms
    // that end in the id: /channels/x/123, /groups/x/videos/123, /showcase/x/video/123.
    const at = parts.findIndex((p) => VIMEO_ID.test(p));
    if (at < 0) return null;
    return vimeo(parts[at], parts[at + 1] ?? u.searchParams.get("h"));
  }
  return null;
}

function youtube(id: string | null | undefined): IntroVideo | null {
  return id && YOUTUBE_ID.test(id) ? { provider: "youtube", id } : null;
}

function vimeo(id: string | undefined, hash: string | null | undefined): IntroVideo | null {
  if (!id || !VIMEO_ID.test(id)) return null;
  return hash && VIMEO_HASH.test(hash) ? { provider: "vimeo", id, hash } : { provider: "vimeo", id };
}

/**
 * The address the <iframe> loads. `autoplay` only where a person has just
 * pressed "Watch" (the modal); the About page waits for a press.
 */
export function introVideoEmbedUrl(video: IntroVideo, { autoplay = false } = {}): string {
  if (video.provider === "youtube") {
    const q = new URLSearchParams({ rel: "0", modestbranding: "1", playsinline: "1" });
    if (autoplay) q.set("autoplay", "1");
    return `https://www.youtube-nocookie.com/embed/${video.id}?${q}`;
  }
  const q = new URLSearchParams({ dnt: "1" });
  if (video.hash) q.set("h", video.hash);
  if (autoplay) q.set("autoplay", "1");
  return `https://player.vimeo.com/video/${video.id}?${q}`;
}

/** The origins the CSP's frame-src lists for it. */
export const INTRO_VIDEO_FRAME_ORIGINS = ["https://www.youtube-nocookie.com", "https://player.vimeo.com"] as const;
