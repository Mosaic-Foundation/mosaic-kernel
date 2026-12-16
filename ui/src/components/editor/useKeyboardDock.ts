import { useEffect, useState } from "react";
import { onScreen, SETTLE_MS } from "../../utils/editingInView";

/**
 * At phone width, while the field has focus and is on screen, the toolbar
 * docks as one row directly above the keyboard (Submit and Save, phone
 * layout). Its offset from the bottom is the keyboard's height, read from the
 * visual viewport. iOS reports that late while the page moves, so the toolbar
 * hides while anything moves and is placed once it is still; scrolled away
 * from its field (cursor still in it) it stays hidden and the pinned bar,
 * with Submit, is back (Adam, 2026-10-13).
 */
export function useKeyboardDock(
  focused: boolean,
  field: React.RefObject<HTMLElement | null>,
): { docked: boolean; bottom: number; shown: boolean } {
  const [bottom, setBottom] = useState(0);
  const [shown, setShown] = useState(false);
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const onChange = () => setPhone(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  useEffect(() => {
    const vv = window.visualViewport;
    // `shown` only matters while docked; it is decided afresh on every dock.
    if (!focused || !phone || !vv) return;
    const settleNow = () => {
      setBottom(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
      setShown(field.current ? onScreen(field.current) : false);
    };
    let settle: ReturnType<typeof setTimeout> | undefined;
    const onMove = () => {
      setShown(false);
      clearTimeout(settle);
      settle = setTimeout(settleNow, SETTLE_MS);
    };
    settleNow();
    vv.addEventListener("resize", onMove);
    vv.addEventListener("scroll", onMove);
    window.addEventListener("scroll", onMove, { passive: true });
    return () => {
      clearTimeout(settle);
      vv.removeEventListener("resize", onMove);
      vv.removeEventListener("scroll", onMove);
      window.removeEventListener("scroll", onMove);
    };
  }, [focused, phone, field]);
  return { docked: focused && phone, bottom, shown };
}
