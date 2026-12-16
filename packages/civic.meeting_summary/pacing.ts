// civic.meeting_summary — one request at a time, with a gap, to a service
// that limits requests per second.
//
// A run asks for one transcript per meeting, back to back, and a hub's
// waiting meetings are asked for again on every run. Supadata answered those
// bursts "Request rate limit on current plan was exceeded" (Dec 2026), which
// left meetings waiting that had a transcript to give.

/** The least time between two transcript requests. */
export const TRANSCRIPT_GAP_MS = 1500;

/**
 * Wrap `call` so each call starts at least `gapMs` after the previous one
 * started, and calls never overlap. `now` and `sleep` are injected for tests.
 */
export function paced<A extends unknown[], R>(
  call: (...args: A) => Promise<R>,
  gapMs: number,
  clock: { now: () => number; sleep: (ms: number) => Promise<void> } = {
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  },
): (...args: A) => Promise<R> {
  let last = -Infinity;
  let queue: Promise<unknown> = Promise.resolve();
  return (...args: A) => {
    const run = queue.then(async () => {
      const wait = last + gapMs - clock.now();
      if (wait > 0) await clock.sleep(wait);
      last = clock.now();
      return call(...args);
    });
    // The next call waits for this one to settle, whether it worked or not.
    queue = run.catch(() => undefined);
    return run;
  };
}
