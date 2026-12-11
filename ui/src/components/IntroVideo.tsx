import { useEffect, useRef, useState } from "react";
import { introVideoEmbedUrl, type IntroVideo } from "../../../src/shared/introVideo";
import { useHub } from "../config/hub";
import Modal from "./Modal";
import "./IntroVideo.css";

/**
 * The hub's intro video (copy.intro_video, Adam 2026-12-10): a 16:9 frame
 * from YouTube's no-cookie player or Vimeo's (src/shared/introVideo.ts).
 * Nothing renders it unless the hub has set a video.
 */
export function IntroVideoFrame({
  video,
  title,
  autoplay = false,
  frameRef,
}: {
  video: IntroVideo;
  title: string;
  autoplay?: boolean;
  frameRef?: React.Ref<HTMLDivElement>;
}) {
  return (
    <div className="intro-video-frame" ref={frameRef}>
      <iframe
        src={introVideoEmbedUrl(video, { autoplay })}
        title={title}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        loading={autoplay ? "eager" : "lazy"}
      />
    </div>
  );
}

/**
 * The video in the one Modal: focus stays inside, Escape, × and the backdrop
 * close it, and closing unmounts the frame, which stops the video.
 */
export function IntroVideoModal({ video, onClose }: { video: IntroVideo; onClose: () => void }) {
  const hub = useHub();
  const frameRef = useRef<HTMLDivElement>(null);

  // A player may take focus for itself as it starts (Vimeo does on phones),
  // and keys pressed inside a player's frame never reach this page, so
  // Escape would stop working. While the video starts, focus that lands in
  // the frame without the person tabbing there goes back to the close
  // button. Tabbing in on purpose, or later, is left alone.
  useEffect(() => {
    const opened = Date.now();
    let lastTab = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") lastTab = Date.now();
    };
    const onBlur = () => {
      window.setTimeout(() => {
        const frame = frameRef.current?.querySelector("iframe");
        if (!frame || document.activeElement !== frame) return;
        const now = Date.now();
        if (now - opened > 5000 || now - lastTab < 1000) return;
        frameRef.current?.closest("dialog")?.querySelector<HTMLElement>(".modal-close")?.focus();
      }, 0);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  return (
    <Modal
      title="Intro video"
      titleClassName="intro-video-modal-title"
      closeLabel="Close the video"
      className="intro-video-modal"
      bodyClassName="intro-video-modal-body"
      onClose={onClose}
    >
      <IntroVideoFrame video={video} title={`${hub.name} intro video`} autoplay frameRef={frameRef} />
    </Modal>
  );
}

/**
 * A "Watch the intro video" control that opens the modal, or nothing when the
 * hub has no video. `className` styles the trigger to sit with its neighbours.
 */
export function WatchIntroVideo({ className, variant = "button" }: { className?: string; variant?: "button" | "link" }) {
  const hub = useHub();
  const video = hub.intro_video;
  const [open, setOpen] = useState(false);
  if (!video) return null;
  return (
    <>
      <button
        type="button"
        className={`${variant === "link" ? "intro-video-link" : ""}${className ? ` ${className}` : ""}`.trim()}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Watch the intro video
      </button>
      {open && <IntroVideoModal video={video} onClose={() => setOpen(false)} />}
    </>
  );
}
