// Roundup: a regular public page of what's happening on the hub (closing
// soon, new, results), with text ready to paste into Facebook groups and
// anywhere else, and an email to admins when one is ready (plan of
// 2026-12-18, Adam). Off until a hub switches it on.
//
// Apps can't post into Facebook groups (Meta removed the Groups API on
// April 22, 2024), so the feature makes the hand step fast: a page whose link
// previews well, the text to paste, and the hub's list of places to tick off.
//
// SEPARATE FROM EVERY OTHER PLUGIN (Adam, 2026-12-18). It reads only what the
// kernel offers every feature (the public feed and what closes soon) and
// its own two tables. Switching Fediverse, or any other plugin, off or on
// changes nothing here, and the reverse; the Fediverse account keeps its own
// roundups and its own frequency.
//
// A hub feature built as a plugin package is (src/plugins/feature.ts): one
// folder, the SDK and src/shared/ only, its switch plugin.roundup.enabled.

import { Router } from "express";
import {
  currentHubId,
  getSettingSync,
  hubContext,
  NotFoundError,
  offices,
  route,
  ValidationError,
  type FeatureHost,
  type FeaturePackage,
} from "../../src/sdk/index.js";
import { ROUNDUP_MANIFEST } from "./manifest.js";
import { dbStore, type RoundupStore } from "./store.js";
import {
  countsLine,
  DAY_KEY,
  dayOf,
  INTERVAL_KEY,
  intervalOf,
  OPENING_KEY,
  openingLine,
  parsePlaces,
  periodLabel,
  PLACES_KEY,
  shareText,
  type Issue,
} from "./build.js";
import { makeRoundup, runRoundupJob, type JobDeps } from "./job.js";
import { readyEmail, sendReadyEmail } from "./email.js";

const ID = /^\d{4}-\d{2}-\d{2}$/;

function origin(): string {
  return hubContext().baseUrl.replace(/\/$/, "");
}

export function pageUrl(id: string): string {
  return `${origin()}/roundup/${id}`;
}

function settings() {
  return {
    interval: intervalOf(getSettingSync(INTERVAL_KEY)),
    day: dayOf(getSettingSync(DAY_KEY)),
    opening: getSettingSync(OPENING_KEY) ?? null,
    places: parsePlaces(getSettingSync(PLACES_KEY)),
  };
}

/** The text to paste for one roundup, as the hub's settings say it now. */
function textFor(issue: Issue): string {
  const s = settings();
  const hub = hubContext();
  return shareText({
    sections: issue.sections,
    opening: openingLine(s.opening, hub.name, s.interval),
    pageUrl: pageUrl(issue.id),
    origin: origin(),
    timeZone: hub.timeZone,
  });
}

/** A roundup as its public page reads it. */
function publicView(issue: Issue) {
  const hub = hubContext();
  return {
    id: issue.id,
    period_from: issue.period_from,
    period_to: issue.period_to,
    published_at: issue.published_at,
    period: periodLabel(issue.period_from, issue.period_to, hub.timeZone),
    time_zone: hub.timeZone,
    sections: issue.sections,
  };
}

function deps(host: FeatureHost, store: RoundupStore): JobDeps {
  const s = settings();
  return { host, store, timeZone: hubContext().timeZone, interval: s.interval, day: s.day };
}

async function announce(issue: Issue): Promise<number> {
  const hub = hubContext();
  const email = readyEmail({
    hubName: hub.name,
    pageUrl: pageUrl(issue.id),
    sections: issue.sections,
    shareText: textFor(issue),
    places: settings().places,
  });
  return sendReadyEmail(offices.adminEmails(), email);
}

function publicRouter(store: RoundupStore): Router {
  const r = Router();
  // GET /roundup/issues/latest and /roundup/issues/:id: a roundup's page.
  r.get(
    "/issues/:id",
    route(async (req, res) => {
      const id = String(req.params.id ?? "");
      if (id !== "latest" && !ID.test(id)) throw new ValidationError("Not a roundup");
      const issue = id === "latest" ? await store.latest() : await store.issue(id);
      if (!issue) throw new NotFoundError("No roundup yet");
      res.setHeader("Cache-Control", "public, max-age=60");
      res.json(publicView(issue));
    }),
  );
  return r;
}

function adminRouter(host: FeatureHost, store: RoundupStore): Router {
  const r = Router();
  // GET /admin/roundup: the Plugins panel's status.
  r.get(
    "/",
    route(async (_req, res) => {
      const latest = await store.latest();
      const s = settings();
      res.json({
        count: await store.count(),
        latest: latest ? { id: latest.id, url: `/roundup/${latest.id}`, published_at: latest.published_at, counts: countsLine(latest.sections) } : null,
        interval: s.interval,
        day: s.day,
        places: s.places.length,
      });
    }),
  );
  // GET /admin/roundup/issues/:id/share: the admin's tools on a roundup's
  // page: the text to paste and the places, each ticked off or not.
  r.get(
    "/issues/:id/share",
    route(async (req, res) => {
      const id = String(req.params.id ?? "");
      if (!ID.test(id)) throw new ValidationError("Not a roundup");
      const issue = await store.issue(id);
      if (!issue) throw new NotFoundError("No such roundup");
      res.json({
        text: textFor(issue),
        places: settings().places.map((p) => ({ ...p, shared_at: issue.shared[p.key] ?? null })),
      });
    }),
  );
  // POST /admin/roundup/issues/:id/shared {place, shared}: tick a place off, or untick it.
  r.post(
    "/issues/:id/shared",
    route(async (req, res) => {
      const id = String(req.params.id ?? "");
      const place = String((req.body as { place?: unknown })?.place ?? "");
      const shared = Boolean((req.body as { shared?: unknown })?.shared);
      if (!ID.test(id)) throw new ValidationError("Not a roundup");
      if (!settings().places.some((p) => p.key === place)) throw new ValidationError("Not one of the hub's places");
      const now = await store.markShared(id, place, shared ? new Date().toISOString() : null);
      if (!now) throw new NotFoundError("No such roundup");
      res.json({ shared: now });
    }),
  );
  // POST /admin/roundup/run: "Make one now", on any day, without the email.
  r.post(
    "/run",
    route(async (_req, res) => {
      const limited = await host.rateLimit([{ scope: "roundup.run", by: "hub", value: currentHubId(), limit: 20, windowMs: 60 * 60 * 1000 }]);
      if (limited) throw new ValidationError("That's a lot of roundups this hour. Try again later.");
      const issue = await makeRoundup(deps(host, store), new Date());
      res.json(issue ? { made: true, id: issue.id, url: `/roundup/${issue.id}` } : { made: false });
    }),
  );
  return r;
}

const roundup: FeaturePackage = {
  name: "@civic-social/feature-roundup",
  version: "0.1.0",
  displayName: "Roundup",
  manifest: ROUNDUP_MANIFEST,
  server(host: FeatureHost) {
    const store = dbStore(host);
    return {
      routes: [{ path: "/roundup", router: publicRouter(store) }],
      adminRoutes: [{ path: "/roundup", router: adminRouter(host, store) }],
      // A roundup's link pasted into a Facebook group or Mastodon shows the
      // roundup: its dates and what it lists, over the hub's banner.
      shareMeta: {
        section: "roundup",
        async describe(id) {
          const issue = id === "latest" ? await store.latest() : ID.test(id) ? await store.issue(id) : null;
          if (!issue) return null;
          const hub = hubContext();
          return {
            title: `What's happening on ${hub.name}, ${periodLabel(issue.period_from, issue.period_to, hub.timeZone)}`,
            description: `${countsLine(issue.sections)}. See what's open and have your say.`,
            image: null,
          };
        },
      },
      jobs: {
        roundup: async ({ now }) => ({ status: 200, body: { ...(await runRoundupJob({ ...deps(host, store), announce }, now)) } }),
      },
    };
  },
};

export default roundup;
