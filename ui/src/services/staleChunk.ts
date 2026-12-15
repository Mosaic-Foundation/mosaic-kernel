// A tab opened before a release asks for a page's code by the old build's
// file names. After the release those files are gone: Vercel answers the
// missing /assets/<page>-<hash>.js with index.html (the catch-all rewrite),
// the browser refuses it as a script, and the page's lazy import fails. With
// nothing to catch that, React unmounts the whole app and the tab goes blank
// until the person refreshes (Floyd, Dec 15 2026).
//
// The cure is the refresh the person would do: reload once, so the tab picks
// up the new build. Once only: a reload within RELOAD_WINDOW_MS of the last
// one shows the "Reload" message instead (PageErrorBoundary), so a file that
// is really missing never loops.

const KEY = "civic:stale-chunk-reload";

/**
 * The tab is already going somewhere else. Leaving a page cancels the page
 * code it was still downloading, and Safari reports that as the same failed
 * import; reloading then would yank the person back to the page they left
 * (CI's WebKit runs: "navigation to /votes interrupted by another navigation
 * to /", Dec 15 2026). Set on pagehide/beforeunload, cleared when a page is
 * shown again from the back-forward cache.
 */
let leaving = false;
const RELOAD_WINDOW_MS = 30_000;

/** Is this the error a failed page-code download throws? Chrome, Firefox and Safari word it differently. */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError|Loading chunk [\w-]+ failed/i.test(
    message,
  );
}

function lastReload(): number {
  try {
    return Number(window.sessionStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Reload the page to pick up the new build, unless this tab already did in
 * the last 30 seconds. True when a reload has started.
 */
export function reloadForNewBuild(now = Date.now()): boolean {
  if (leaving) return false;
  if (now - lastReload() < RELOAD_WINDOW_MS) return false;
  try {
    window.sessionStorage.setItem(KEY, String(now));
  } catch {
    // No storage (private mode in an old Safari): no way to know we tried, so do not reload.
    return false;
  }
  window.location.reload();
  return true;
}

/** Track when the tab is leaving, so a cancelled download never reloads it. Call once, before render. */
export function installStaleChunkReload(): void {
  window.addEventListener("beforeunload", () => {
    leaving = true;
    // A "Leave anyway?" answered No keeps the page: if it is still here in a
    // few seconds, it did not leave. (A page that left runs no more timers.)
    window.setTimeout(() => {
      leaving = false;
    }, 3000);
  });
  window.addEventListener("pagehide", () => {
    leaving = true;
  });
  window.addEventListener("pageshow", () => {
    leaving = false;
  });
  // No vite:preloadError listener: it fired for the background preloads too
  // (preloadPages), whose failures are harmless, and reloaded pages nobody
  // asked to change. Vite rethrows instead, the page the person opens fails
  // its lazy import, and PageErrorBoundary does the reload-once.
}
