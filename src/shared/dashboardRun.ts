// Running the console Dashboard's sections (the dashboard slice, 2026-10-17),
// shared by both sides of the console split: the hub runs its own sections
// (src/operator/dashboard/registry.ts) and the console (Mosaic-Foundation/mosaic-console) runs
// the ones that read outside services. Pure: no database, no
// settings.
//
// Every loader runs at once, each under its own timeout, so one slow source
// never blanks the page: a section that times out or throws comes back with
// `status` saying so, and the others still render.

export interface SectionContext {
  now: Date;
  /** The manual refresh: skip the one-minute caches. */
  fresh: boolean;
  /**
   * The console's first, quick answer (Dec 2026). The hubs section waits on no
   * hub: a hub with a cached health answer gets it, the others come back with
   * `health: null` and `health_pending: true`. Slow sections (`deferred`) come
   * back with status "pending" and no data. The console then asks for each
   * pending hub and section on its own, so the page shows at once and awake
   * hubs fill in first. Without it every section waits, as before.
   */
  quick?: boolean;
  /** Only these hubs in the hubs section (the console's per-hub check). */
  hubIds?: readonly string[];
}

export interface DashboardSection {
  /** Stable id; the UI's renderer is keyed by it. */
  readonly id: string;
  /** The heading on the page. */
  readonly name: string;
  readonly load: (ctx: SectionContext) => Promise<unknown>;
  /** Defaults to SECTION_TIMEOUT_MS. */
  readonly timeoutMs?: number;
  /** Slow enough that a quick answer leaves it out (status "pending"). */
  readonly deferred?: boolean;
}

/** Long enough for any section's database reads and an outside service's 5 s. */
export const SECTION_TIMEOUT_MS = 8_000;
/** The hubs section: every hub's health, retries included, five at a time. */
export const HUBS_TIMEOUT_MS = 60_000;

export interface SectionResult {
  id: string;
  name: string;
  /** pending: left out of a quick answer; ask for the section on its own. */
  status: "ok" | "timeout" | "error" | "pending";
  /** How long the loader took (or the timeout). */
  ms: number;
  data: unknown;
  /** One line when status is not ok. */
  message?: string;
}

export interface DashboardPayload {
  gathered_at: string;
  sections: SectionResult[];
}

class SectionTimeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SectionTimeout(`took longer than ${ms / 1000} s`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

export async function runSection(section: DashboardSection, ctx: SectionContext): Promise<SectionResult> {
  const started = Date.now();
  const timeoutMs = section.timeoutMs ?? SECTION_TIMEOUT_MS;
  try {
    const data = await withTimeout(Promise.resolve().then(() => section.load(ctx)), timeoutMs);
    return { id: section.id, name: section.name, status: "ok", ms: Date.now() - started, data };
  } catch (err) {
    const timedOut = err instanceof SectionTimeout;
    if (!timedOut) console.warn(`[dashboard] section ${section.id} failed:`, err);
    return {
      id: section.id,
      name: section.name,
      status: timedOut ? "timeout" : "error",
      ms: Date.now() - started,
      data: null,
      message: timedOut ? `This section ${(err as Error).message}.` : "This section could not be loaded.",
    };
  }
}

export async function runSections(sections: readonly DashboardSection[], ctx: SectionContext): Promise<SectionResult[]> {
  return Promise.all(
    sections.map((s) =>
      ctx.quick && s.deferred
        ? { id: s.id, name: s.name, status: "pending" as const, ms: 0, data: null, message: "Still loading." }
        : runSection(s, ctx),
    ),
  );
}
