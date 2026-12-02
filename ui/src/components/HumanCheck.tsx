// Cloudflare Turnstile on the public forms: asking for a sign-in code,
// joining the waitlist, sending feedback (src/services/botDefense.ts).
//
// On only when the hub's config carries `turnstile_site_key`. Without it the
// hook renders nothing and every token is undefined, which the server accepts
// because its check is off too.
//
// The widget runs in "interaction-only" mode: most people never see it; a
// visitor Cloudflare is unsure of gets a box to tick. A token works once, so
// the form calls `takeToken()` for each send and the widget fetches the next
// one on its own.

import { useCallback, useEffect, useRef } from "react";
import { useHub } from "../config/hub";

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const WAIT_MS = 15_000;

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile did not load")));
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Turnstile did not load"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export interface HumanCheck {
  /** Put this inside the form; it is empty unless the check is on. */
  widget: React.ReactNode;
  /**
   * The token for one send, waiting a little for Turnstile when it is still
   * working; undefined when the check is off or no token came (the server
   * then answers with a message asking the visitor to finish the check).
   */
  takeToken(): Promise<string | undefined>;
}

export function useHumanCheck(): HumanCheck {
  const hub = useHub();
  const siteKey = hub.config?.turnstile_site_key ?? null;
  const box = useRef<HTMLDivElement | null>(null);
  const widgetId = useRef<string | null>(null);
  const token = useRef<string | null>(null);
  const waiters = useRef<Array<(t: string) => void>>([]);

  useEffect(() => {
    if (!siteKey || !box.current) return;
    let cancelled = false;
    const el = box.current;
    loadTurnstile()
      .then((api) => {
        if (cancelled) return;
        widgetId.current = api.render(el, {
          sitekey: siteKey,
          appearance: "interaction-only",
          "refresh-expired": "auto",
          callback: (t: string) => {
            token.current = t;
            const ready = waiters.current;
            waiters.current = [];
            for (const w of ready) w(t);
          },
          "expired-callback": () => {
            token.current = null;
          },
          "error-callback": () => {
            token.current = null;
          },
        });
      })
      .catch(() => {
        // Blocked or offline: the form still sends, and the server says what to do.
      });
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
      token.current = null;
    };
  }, [siteKey]);

  const takeToken = useCallback(async (): Promise<string | undefined> => {
    if (!siteKey) return undefined;
    const now =
      token.current ??
      (await new Promise<string | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), WAIT_MS);
        waiters.current.push((t) => {
          clearTimeout(timer);
          resolve(t);
        });
      }));
    // Used once: clear it and ask Turnstile for the next.
    token.current = null;
    if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
    return now ?? undefined;
  }, [siteKey]);

  const widget = siteKey ? <div ref={box} className="human-check" /> : null;
  return { widget, takeToken };
}
