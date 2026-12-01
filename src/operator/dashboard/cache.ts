// A one-minute cache per server instance, for the Dashboard's reads of hubs'
// health and of the outside services (ADR-007): the page refreshes every
// minute, so each source is asked at most once a minute per instance. The
// manual refresh passes `fresh` and asks again.

export const CACHE_MS = 60_000;

const entries = new Map<string, { at: number; value: Promise<unknown>; settled?: { value: unknown } }>();

export function cached<T>(key: string, fresh: boolean, load: () => Promise<T>, ttlMs = CACHE_MS): Promise<T> {
  const hit = entries.get(key);
  if (!fresh && hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = load();
  entries.set(key, { at: Date.now(), value });
  value.then(
    (v) => {
      const entry = entries.get(key);
      if (entry?.value === value) entry.settled = { value: v };
    },
    // A failed read is not kept: the next request tries again.
    () => {
      if (entries.get(key)?.value === value) entries.delete(key);
    },
  );
  return value;
}

/** A cached answer that has already arrived and is still fresh, without asking again. */
export function peekCached<T>(key: string, ttlMs = CACHE_MS): T | undefined {
  const hit = entries.get(key);
  if (!hit?.settled || Date.now() - hit.at >= ttlMs) return undefined;
  return hit.settled.value as T;
}

/** Tests only. */
export function clearDashboardCache(): void {
  entries.clear();
}
