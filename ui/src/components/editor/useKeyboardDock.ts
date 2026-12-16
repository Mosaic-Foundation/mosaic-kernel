import { useEffect, useState } from "react";
import { SETTLE_MS } from "../../utils/editingInView";

/**
 * At phone width, while the cursor is in the editor, the toolbar docks as one
 * row directly above the keyboard and stays there the whole time, scrolling
 * included (Adam, 2026-12-16: it came and went, and vanished after a scroll).
 * Its offset from the bottom is the keyboard's height, read from the visual
 * viewport on every frame it moves. Only while the keyboard itself opens or
 * closes (the viewport changes size) does it fade, since iOS reports that
 * edge late; it is back as soon as the size settles.
 */
export function useKeyboardDock(
  focused: boolean,
): { docked: boolean; bottom: number; shown: boolean } {
  const [bottom, setBottom] = useState(0);
  const [shown, setShown] = useState(true);
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const onChange = () => setPhone(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!focused || !phone || !vv) return;
    let frame = 0;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let height = vv.height;
    const place = () => {
      frame = 0;
      setBottom(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    };
    const follow = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    const onResize = () => {
      follow();
      if (Math.abs(vv.height - height) < 1) return;
      height = vv.height;
      setShown(false);
      clearTimeout(settle);
      settle = setTimeout(() => {
        place();
        setShown(true);
      }, SETTLE_MS);
    };
    // Placed on the next frame, shown afresh each time it docks.
    frame = requestAnimationFrame(() => {
      place();
      setShown(true);
    });
    vv.addEventListener("resize", onResize);
    vv.addEventListener("scroll", follow);
    window.addEventListener("scroll", follow, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settle);
      vv.removeEventListener("resize", onResize);
      vv.removeEventListener("scroll", follow);
      window.removeEventListener("scroll", follow);
    };
  }, [focused, phone]);
  return { docked: focused && phone, bottom, shown };
}
