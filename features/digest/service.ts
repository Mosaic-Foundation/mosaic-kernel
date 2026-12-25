// features/digest/service.ts — pure assembly + formatting.
//
// Stateless: no DB, no env, no network. The caller passes the user, the
// list of already-filtered events, and hub context. The service returns
// a fully-formed DigestEmail ready to hand to the mailer, or null when
// the user has no new activity to report.
//
// Phase 3 — feed-worthiness, kind, pill label, and link all come from the
// single shared classifier (src/shared/feedActivity.ts), the same one the web
// feed uses. The digest groups the classifier's kinds into email sections and
// renders each with a pill color that mirrors the feed's per-kind palette
// (inlined as hex literals — email clients don't read CSS variables).

import {
  briefResponseContext,
  classifyActivity,
  classifiedType,
  DECLARED_COLORS,
  DECLARED_FEED_KINDS,
  type Activity,
  type ActivityKind,
  type ClassifierEvent,
} from "../../src/shared/feedActivity.js";
import { SPACE_KINDS, SPACE_PALETTE } from "../../src/shared/spacePalette.js";
import { sortDigestItems } from "./filter.js";
import { hubKindOf, participantNoun } from "../../src/shared/hubKind.js";
import { getSettingSync, KEYS } from "../../src/sdk/index.js";
import { isSubstantiveEdit } from "../../src/shared/substantiveEdit.js";
import { defaultGoverningBodyShort } from "../../src/shared/jurisdictionType.js";
import { briefPillFor } from "../../src/shared/hubCopy.js";
import type {
  DigestAssemblyInput,
  DigestEmail,
  DigestEvent,
  DigestHubContext,
  DigestItem,
} from "./models.js";

// --- Personal items: "Replies to you" (2026-12-24) ---------------------------

/** The digest row kind for replies to the reader's comments; its own section, first. */
export const REPLY_KIND = "replies-to-you";
const REPLY_SECTION = "replies_to_you";

/** One reply in the window, as the host resolved it (who it answers stays server-side). */
export interface ReplyInWindow {
  /** The reply's comment id. */
  id: string;
  /** Who wrote it ("anonymous" for an anonymous reply). */
  actor: string;
  /** Who wrote the comment it answers. */
  parent_author_id: string;
  /** The item both are on. */
  target_id: string;
  /** Shown name: the author's, or "Someone" for an anonymous reply. */
  author_label: string;
  body_preview: string;
  timestamp: string;
}

/**
 * One digest row per item where someone answered THIS user's comments (never
 * their own replies), however many replies came in the window. Adam
 * (2026-12-24): no separate email; replies ride the digest at the person's own
 * frequency, and a reply alone is enough to send it. Pure: the host resolves
 * the parent authors and the items.
 */
export function buildReplyItems(input: {
  user_id: string;
  replies: readonly ReplyInWindow[];
  /** target_id → { title, href (absolute) }. */
  targets: Record<string, { title: string; href: string }>;
  /** target_id → the item's other news ("2 new comments, and it was edited"), added to its reply row. */
  also_news?: ReadonlyMap<string, string>;
}): DigestItem[] {
  const byTarget = new Map<string, ReplyInWindow[]>();
  for (const r of input.replies) {
    if (r.parent_author_id !== input.user_id) continue;
    if (r.actor === input.user_id) continue;
    if (!input.targets[r.target_id]) continue;
    const list = byTarget.get(r.target_id) ?? [];
    list.push(r);
    byTarget.set(r.target_id, list);
  }
  const items: DigestItem[] = [];
  for (const [targetId, list] of byTarget) {
    const target = input.targets[targetId]!;
    const latest = [...list].sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0]!;
    const quote = truncate(latest.body_preview, 140);
    const also = input.also_news?.get(targetId);
    const replied =
      list.length === 1
        ? `${latest.author_label} replied to your comment: \u201c${quote}\u201d`
        : `${list.length} new replies to your comments. Latest from ${latest.author_label}: \u201c${quote}\u201d`;
    items.push({
      kind: REPLY_KIND,
      color: "generic",
      title: target.title,
      pill_label: list.length === 1 ? "Reply to you" : `${list.length} replies to you`,
      summary: also ? `${replied} Also: ${also}` : replied,
      action_url: target.href,
      timestamp: latest.timestamp,
      thumbnail_url: null,
    });
  }
  return items;
}

// --- Personal items: "Things you follow" (2026-12-24) -------------------------

/** The digest row kind for activity on things the reader follows; its own section, after replies. */
export const FOLLOW_KIND = "things-you-follow";
const FOLLOW_SECTION = "things_you_follow";

/** Something new on an item, as the host read it from the window's events. */
export interface FollowedActivity {
  target_id: string;
  what: "comment" | "edit";
  actor: string;
  timestamp: string;
  /** For a reply: who wrote the comment it answers (that person hears of it under "Replies to you"). */
  answers?: string | null;
}

/**
 * One row per item THIS user follows that has something new from someone
 * else: new comments and replies, and edits. One line however much happened,
 * at the person's own frequency, never an email of its own (Adam 2026-09-03 on
 * edits, 2026-12-24 on following). What the digest already lists for everyone
 * (a vote opening, results) is not repeated here. A reply to the reader's own
 * comment is left to "Replies to you".
 */
export function buildFollowItems(input: {
  user_id: string;
  activity: readonly FollowedActivity[];
  /** target_id → who follows it (src/services/follows.ts). */
  followers: ReadonlyMap<string, ReadonlySet<string>>;
  /** target_id → { title, href (absolute) }. */
  targets: Record<string, { title: string; href: string }>;
  /** Items already listed under "Replies to you": their news goes on that row instead. */
  skip?: ReadonlySet<string>;
}): DigestItem[] {
  const items: DigestItem[] = [];
  for (const [targetId, news] of followNews(input)) {
    if (input.skip?.has(targetId)) continue;
    const target = input.targets[targetId]!;
    items.push({
      kind: FOLLOW_KIND,
      color: "generic",
      title: target.title,
      pill_label: "Following",
      summary: `${news.sentence.charAt(0).toUpperCase()}${news.sentence.slice(1)}${news.edits ? " Every change is kept on the page." : ""}`,
      action_url: news.comments ? target.href : `${target.href}#edits`,
      timestamp: news.latest,
      thumbnail_url: null,
    });
  }
  return items;
}

/** What's new on each followed item for this reader: counts and one sentence ("2 new comments, and it was edited."). */
function followNews(input: {
  user_id: string;
  activity: readonly FollowedActivity[];
  followers: ReadonlyMap<string, ReadonlySet<string>>;
  targets: Record<string, { title: string; href: string }>;
}): Map<string, { comments: number; edits: number; latest: string; sentence: string }> {
  const byTarget = new Map<string, { comments: number; edits: number; latest: string }>();
  for (const a of input.activity) {
    if (a.actor === input.user_id) continue;
    if (a.answers === input.user_id) continue;
    if (!input.followers.get(a.target_id)?.has(input.user_id)) continue;
    if (!input.targets[a.target_id]) continue;
    const cur = byTarget.get(a.target_id) ?? { comments: 0, edits: 0, latest: a.timestamp };
    if (a.what === "comment") cur.comments += 1;
    else cur.edits += 1;
    if (a.timestamp > cur.latest) cur.latest = a.timestamp;
    byTarget.set(a.target_id, cur);
  }
  const out = new Map<string, { comments: number; edits: number; latest: string; sentence: string }>();
  for (const [targetId, agg] of byTarget) {
    const parts: string[] = [];
    if (agg.comments) parts.push(agg.comments === 1 ? "1 new comment" : `${agg.comments} new comments`);
    if (agg.edits) parts.push(agg.edits === 1 ? "it was edited" : `it was edited ${agg.edits} times`);
    out.set(targetId, { ...agg, sentence: `${parts.join(", and ")}.` });
  }
  return out;
}

/**
 * The reader's personal rows: one per item, never two (Adam 2026-12-24). An
 * item with a reply to the reader is listed under "Replies to you", and that
 * row also carries its other news; it is then left out of "Things you follow".
 */
export function buildPersonalItems(input: {
  user_id: string;
  replies: readonly ReplyInWindow[];
  activity: readonly FollowedActivity[];
  followers: ReadonlyMap<string, ReadonlySet<string>>;
  targets: Record<string, { title: string; href: string }>;
}): DigestItem[] {
  const news = followNews(input);
  const replied = new Set(
    input.replies
      .filter((r) => r.parent_author_id === input.user_id && r.actor !== input.user_id && input.targets[r.target_id])
      .map((r) => r.target_id),
  );
  const alsoNews = new Map<string, string>();
  for (const id of replied) {
    const n = news.get(id);
    if (n) alsoNews.set(id, n.sentence);
  }
  return [
    ...buildReplyItems({ user_id: input.user_id, replies: input.replies, targets: input.targets, also_news: alsoNews }),
    ...buildFollowItems({ ...input, skip: replied }),
  ];
}

// --- Assembly ---------------------------------------------------------------

/**
 * Turn a user + a list of events into a ready-to-send digest email.
 * Returns null when nothing survives filtering — the caller skips the
 * send and does NOT advance `last_digest_sent_at`.
 */
export function assembleDigestForUser(
  input: DigestAssemblyInput,
): DigestEmail | null {
  const titles = input.process_titles ?? {};
  const thumbnails = input.process_thumbnails ?? {};
  const items: DigestItem[] = [];
  for (const event of input.events) {
    const activity = classifyActivity(event as ClassifierEvent);
    if (!activity) continue;
    items.push(
      eventToItem(event, activity, titles, thumbnails, input.hub.ui_base_url, input.result_line),
    );
  }

  for (const item of input.personal_items ?? []) items.push(item);

  if (items.length === 0) return null;

  const sorted = sortDigestItems(items);
  const subject = buildSubject(input.hub, sorted.length, new Date());
  const html = formatDigestHtml(sorted, input.hub, subject);
  const text = formatDigestText(sorted, input.hub, subject);

  return {
    user_id: input.user.id,
    to: input.user.email,
    subject,
    html,
    text,
    item_count: sorted.length,
  };
}

/**
 * Absolutize a classifier href for email. The classifier returns either an
 * absolute URL (the event's own action_url, possibly an external link) or a
 * relative SPA path (wordcloud/proposal/conversation pages). Email links must
 * be absolute, so prefix relative paths with the hub UI base.
 */
function absolutize(href: string, uiBase: string): string {
  if (/^https?:\/\//i.test(href)) return href;
  return `${uiBase.replace(/\/$/, "")}${href}`;
}

function eventToItem(
  event: DigestEvent,
  activity: Activity,
  titles: Record<string, string>,
  thumbnails: Record<string, string>,
  uiBase: string,
  resultLine: DigestAssemblyInput["result_line"],
): DigestItem {
  const { title, summary } = digestTitleSummary(activity, event, titles, resultLine);
  return {
    kind: activity.kind,
    color: activity.color,
    title,
    // Pill label is the classifier's — identical to the feed card pill,
    // including a vote brief's "Brief to the <board>" (2026-10-07).
    pill_label:
      activity.kind === "brief"
        ? briefPillFor(
            activity.briefSource,
            getSettingSync(KEYS.COPY_GOVERNING_BODY_SHORT) ||
              defaultGoverningBodyShort(getSettingSync(KEYS.COPY_GOVERNING_BODY_NAME)),
            activity.pill,
          )
        : activity.pill,
    summary,
    action_url: absolutize(activity.href, uiBase),
    timestamp: event.timestamp,
    thumbnail_url: event.process_id
      ? thumbnails[event.process_id] ?? null
      : null,
  };
}

/**
 * Derive the title + 1-line summary for a digest row from its classified kind
 * and the event payload (falling back to the caller-supplied process_titles
 * map). Mirrors the feed's per-kind copy, kept digest-flavored (the email has
 * no fetched description, so summaries are short canned strings or payload
 * data). Pure presentation — feed-worthiness already happened upstream.
 */
function digestTitleSummary(
  activity: Activity,
  event: DigestEvent,
  titles: Record<string, string>,
  resultLine: DigestAssemblyInput["result_line"],
): { title: string; summary: string } {
  const d = event.data as {
    process?: { title?: unknown };
    announcement?: { title?: unknown; body_preview?: unknown };
    news?: { title?: unknown; body_preview?: unknown };
    proposal?: { title?: unknown };
    project?: { title?: unknown };
    headline_result?: unknown;
    participation_count?: unknown;
    meeting_summary?: { meeting_title?: unknown; meeting_date?: unknown; block_count?: unknown };
    meeting_title?: unknown;
    meeting_date?: unknown;
    block_count?: unknown;
  };

  const fromPayload =
    (typeof d?.announcement?.title === "string" && d.announcement.title) ||
    (typeof d?.news?.title === "string" && d.news.title) ||
    (typeof d?.proposal?.title === "string" && d.proposal.title) ||
    (typeof d?.project?.title === "string" && d.project.title) ||
    (typeof d?.process?.title === "string" && d.process.title) ||
    null;
  const fromMap = event.process_id ? titles[event.process_id] : null;
  const rawTitle = fromPayload || fromMap || null;

  switch (activity.kind) {
    case "vote-open":
      return { title: rawTitle ?? "New vote open", summary: "New vote now open — cast your ballot." };

    case "vote-closed": {
      // The vote says its own count (its handler's resultLine, kernel step 3).
      const type = classifiedType(event as ClassifierEvent);
      const line = (type && resultLine?.(type, event.data as Record<string, unknown> | undefined)) || "";
      return {
        title: rawTitle ?? "Vote results",
        summary: line ? `Voting has closed. Final count: ${line}.` : "Voting has closed. No votes were cast.",
      };
    }

    case "vote-results": {
      const count =
        typeof d?.participation_count === "number" ? d.participation_count : 0;
      const noun = participantNoun(hubKindOf(getSettingSync(KEYS.IDENTITY_HUB_KIND)), count, getSettingSync(KEYS.COPY_RESIDENT_NOUN));
      const headline =
        typeof d?.headline_result === "string" ? d.headline_result : "";
      return {
        title: rawTitle ?? "Vote results",
        summary: headline
          ? `${count} ${noun} voted — ${headline}`
          : `${count} ${noun} voted — delivered to ${governingBodyRef()}.`,
      };
    }

    case "meeting": {
      const meetingDate =
        (typeof d?.meeting_summary?.meeting_date === "string" && d.meeting_summary.meeting_date) ||
        (typeof d?.meeting_date === "string" && d.meeting_date) ||
        "";
      const meetingTitle =
        (typeof d?.meeting_summary?.meeting_title === "string" && d.meeting_summary.meeting_title) ||
        (typeof d?.meeting_title === "string" && d.meeting_title) ||
        rawTitle ||
        "Meeting";
      const blockCount =
        typeof d?.meeting_summary?.block_count === "number"
          ? d.meeting_summary.block_count
          : typeof d?.block_count === "number"
            ? d.block_count
            : 0;
      const topicsNoun = blockCount === 1 ? "topic" : "topics";
      return {
        title: meetingTitle,
        summary: `${formatMeetingDate(meetingDate)} · ${blockCount} ${topicsNoun} covered.`,
      };
    }

    case "announcement":
    case "announcement-author": {
      const preview =
        typeof d?.announcement?.body_preview === "string"
          ? d.announcement.body_preview
          : "";
      return { title: rawTitle ?? "New announcement", summary: truncate(preview, 160) };
    }

    case "news": {
      // A News item's own payload, or (copied in before the split) the announcement's.
      const preview =
        typeof d?.news?.body_preview === "string"
          ? d.news.body_preview
          : typeof d?.announcement?.body_preview === "string"
            ? d.announcement.body_preview
            : "";
      return { title: rawTitle ?? "News", summary: truncate(preview, 160) };
    }

    case "wordcloud":
      return { title: rawTitle ?? "Word cloud", summary: "New word cloud open — share your response." };

    case "proposal":
      return { title: rawTitle ?? "New proposal", summary: "A new idea is open for support and discussion." };

    case "proposal-closed":
      return { title: rawTitle ?? "Proposal", summary: "The discussion period has ended." };

    case "project-created":
      return { title: rawTitle ?? "New project", summary: "A new community project was posted." };

    case "project-updated":
      return { title: rawTitle ?? "Project update", summary: "A community project has a new update." };

    case "conversation":
      return { title: rawTitle ?? "New conversation", summary: "Join the conversation and share your view." };

    case "conversation-results":
      return { title: rawTitle ?? "Conversation results", summary: "The conversation has concluded — see the results." };

    case "brief": {
      const brief = (event.data as { brief?: { title?: unknown; headline?: unknown } })
        ?.brief;
      const title =
        (typeof brief?.title === "string" && brief.title) || rawTitle || "Civic Brief";
      const summary =
        (typeof brief?.headline === "string" && brief.headline) ||
        "A process has concluded — see the brief.";
      return { title, summary };
    }

    case "brief-response": {
      // Same shared context line as the feed card, and like the card, NO
      // excerpt — a truncated quote can misrepresent an official
      // statement; the row links to the brief where the response reads in
      // full.
      const data = event.data as {
        brief?: { title?: unknown; source_process_type?: unknown };
      };
      const title =
        (typeof data?.brief?.title === "string" && data.brief.title) ||
        rawTitle ||
        "Civic Brief";
      return {
        title,
        summary: `${briefResponseContext(data?.brief?.source_process_type)}.`,
      };
    }
      default: {
      // A card kind a package declares (A5): its title, and its own line
      // under it, or a plain one.
      const declared = DECLARED_FEED_KINDS.get(activity.kind);
      const line = declared?.digest.summary?.((event.data ?? {}) as Record<string, unknown>) ?? null;
      return { title: rawTitle ?? activity.pill, summary: line || "New on the hub." };
    }
  }
}

// --- Subject ----------------------------------------------------------------

function buildSubject(
  hub: DigestHubContext,
  itemCount: number,
  now: Date,
): string {
  // "Floyd Civic Hub — Sunday, September 6 digest (5 new items)". Spelled
  // out, and "digest" rather than "update" — that is what the person opted
  // into in Settings, and "update" reads like a changed process (Adam,
  // 2026-09-06). This line is also the subtitle at the top of the email.
  const dateLabel = now.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const noun = itemCount === 1 ? "new item" : "new items";
  return `${hub.hub_name} — ${dateLabel} digest (${itemCount} ${noun})`;
}

// --- Sections ---------------------------------------------------------------

/** A section: the space type's (its palette), or one a package's card kind declares (A5). */
type DigestSection = string;

/** The section a card kind renders under: the space type's palette, else the kind's own declaration (A5). */
function sectionOf(kind: ActivityKind): DigestSection {
  if (kind === REPLY_KIND) return REPLY_SECTION;
  if (kind === FOLLOW_KIND) return FOLLOW_SECTION;
  return SPACE_KINDS.get(kind)?.section ?? DECLARED_FEED_KINDS.get(kind)?.digest.section ?? SPACE_PALETTE.fallbackSection;
}

const SECTION_LABELS: Record<string, string> = {
  [REPLY_SECTION]: "Replies to you",
  [FOLLOW_SECTION]: "Things you follow",
  ...Object.fromEntries(SPACE_PALETTE.sections.map((x) => [x.key, x.heading])),
  // Declared sections (A5), each with its heading.
  ...Object.fromEntries([...DECLARED_FEED_KINDS.values()].map((k) => [k.digest.section, k.digest.heading])),
};

const SECTION_ORDER: DigestSection[] = [
  ...new Set([
    // What is the reader's own comes first.
    REPLY_SECTION,
    FOLLOW_SECTION,
    ...SPACE_PALETTE.sections.filter((x) => !x.last).map((x) => x.key),
    // Declared sections (A5), in load order, before the space type's last ones.
    ...[...DECLARED_FEED_KINDS.values()].map((k) => k.digest.section),
    ...SPACE_PALETTE.sections.filter((x) => x.last).map((x) => x.key),
  ]),
];

// --- HTML formatting --------------------------------------------------------

/**
 * Per-PROCESS-TYPE pill hex pairs (2026-08-28): one color per process type
 * across feed, Outcomes, and this email, keyed by the shared classifier's
 * ActivityColor. A package gives its own colours' (its email pair, else its
 * light pair); a family the space type's palette lists takes the palette's
 * instead (mirroring the UI's --type-<color>-* tokens), as on the page;
 * "generic" is the kernel's. Inlined as literals because email clients don't honor CSS vars.
 */
const PILL_COLORS: Record<string, { bg: string; fg: string }> = {
  // The packages' own colours, for families the space type's palette does not list.
  ...Object.fromEntries(
    DECLARED_COLORS.filter((c) => !SPACE_PALETTE.colors.some((s) => s.key === c.key)).map((c) => [c.key, c.email ?? { bg: c.bg, fg: c.fg }]),
  ),
  ...Object.fromEntries(SPACE_PALETTE.colors.flatMap((c) => (c.email ? [[c.key, c.email] as const] : []))),
  generic: { bg: "#dce5f2", fg: "#1f3a66" },
};

// Both stacks fall back through the OS sans family so email clients
// without Inter/Manrope (Outlook on Windows, older webmail) still get a
// clean modern sans rather than reverting to a serif default.
const FONT_BODY =
  "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const FONT_HEADING =
  "Manrope, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

export function formatDigestHtml(
  items: DigestItem[],
  hub: DigestHubContext,
  subject: string,
): string {
  const grouped = groupBySection(items);
  const sections: string[] = [];
  for (const section of SECTION_ORDER) {
    const group = grouped.get(section);
    if (!group || group.length === 0) continue;
    sections.push(renderSectionHtml(SECTION_LABELS[section], group));
  }

  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#fafaf7;font-family:${FONT_BODY};color:#1a1a1a;">
  <div style="max-width:600px;margin:0 auto;padding:32px 24px;background:#ffffff;">
    <h1 style="font-family:${FONT_HEADING};font-size:24px;font-weight:600;margin:0 0 8px;color:#1e3a5f;letter-spacing:-0.005em;">${escapeHtml(hub.hub_name)}</h1>
    <p style="font-size:13px;color:#8a8a8a;margin:0 0 24px;">${escapeHtml(subject)}</p>
    <p style="font-size:15px;line-height:1.5;margin:0 0 16px;">Hello from ${escapeHtml(hub.hub_name)},</p>
    <p style="font-size:15px;line-height:1.5;margin:0 0 24px;">Here's what's new since your last update.</p>
    ${sections.join("\n")}
    <hr style="border:none;border-top:1px solid #e5e5e0;margin:32px 0 16px;" />
    <p style="font-size:12px;color:#8a8a8a;line-height:1.6;margin:0;">
      <a href="${escapeAttr(hub.manage_subscriptions_url)}" style="color:#2c7be5;">Change digest frequency</a>
      &nbsp;·&nbsp;
      <a href="${escapeAttr(hub.unsubscribe_url)}" style="color:#2c7be5;">Unsubscribe</a>
    </p>
    ${hub.postal_address ? `<p style="font-size:12px;color:#8a8a8a;margin:12px 0 0;">${escapeHtml(hub.postal_address)}</p>` : ""}
  </div>
</body>
</html>`;
}

function renderSectionHtml(label: string, items: DigestItem[]): string {
  // Each row is a <table> wrapped in a single <a display:block> so the
  // entire row — title, summary, pill, and the whitespace between — is
  // one click target. The pill color is per-row (item.kind) so a section
  // with mixed kinds (e.g. admin + board announcements) colors each
  // correctly.
  const rows = items
    .map((item) => {
      // Fallback to generic: an item built by older code (or a fixture)
      // without a color must render a plain pill, never crash the send.
      const { bg, fg } = PILL_COLORS[item.color] ?? PILL_COLORS.generic;
      const thumbCell = item.thumbnail_url
        ? `
              <td valign="top" width="60" style="padding:0 12px 0 0;">
                <img src="${escapeAttr(item.thumbnail_url)}" alt="" width="60" height="60" style="display:block;width:60px;height:60px;border-radius:8px;object-fit:cover;border:0;" />
              </td>`
        : "";
      const summaryBlock = item.summary
        ? `<div style="font-family:${FONT_BODY};font-size:14px;color:#595959;line-height:1.5;margin:6px 0 0;">${escapeHtml(item.summary)}</div>`
        : "";
      return `
        <li style="margin:0 0 18px;padding:0;list-style:none;">
          <a href="${escapeAttr(item.action_url)}" style="display:block;text-decoration:none;color:inherit;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">
              <tr>
                ${thumbCell}
                <td valign="top" style="padding:0 12px 0 0;">
                  <span style="display:inline-block;background:${bg};color:${fg};font-family:${FONT_BODY};font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;padding:3px 10px;border-radius:9999px;margin:0 0 8px;">${escapeHtml(item.pill_label)}</span>
                  <div style="font-family:${FONT_HEADING};color:#1a1a1a;font-weight:600;font-size:18px;line-height:1.25;">${escapeHtml(item.title)}</div>
                  ${summaryBlock}
                </td>
                <td valign="top" align="right" width="16" style="white-space:nowrap;font-family:${FONT_BODY};font-size:18px;line-height:1.25;color:#9ca3af;">&rsaquo;</td>
              </tr>
            </table>
          </a>
        </li>
      `;
    })
    .join("");

  return `
    <section style="margin:0 0 28px;">
      <h2 style="font-family:${FONT_BODY};font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;color:#595959;margin:0 0 14px;">${escapeHtml(label)}</h2>
      <ul style="margin:0;padding:0;">${rows}</ul>
    </section>
  `;
}

// --- Plain-text formatting --------------------------------------------------

export function formatDigestText(
  items: DigestItem[],
  hub: DigestHubContext,
  subject: string,
): string {
  const grouped = groupBySection(items);
  const sections: string[] = [];
  for (const section of SECTION_ORDER) {
    const group = grouped.get(section);
    if (!group || group.length === 0) continue;
    const label = SECTION_LABELS[section].toUpperCase();
    const rows = group
      .map((item) => {
        // Plain-text counterpart: pill label trails the title in
        // brackets so the type signal still travels.
        const body = item.summary ? `\n  ${item.summary}` : "";
        return `• ${item.title} [${item.pill_label}]${body}\n  ${item.action_url}`;
      })
      .join("\n\n");
    sections.push(`${label}\n${"-".repeat(label.length)}\n${rows}`);
  }

  return [
    hub.hub_name,
    subject,
    "",
    `Hello from ${hub.hub_name},`,
    "",
    "Here's what's new since your last update.",
    "",
    sections.join("\n\n"),
    "",
    "---",
    `Change digest frequency: ${hub.manage_subscriptions_url}`,
    `Unsubscribe: ${hub.unsubscribe_url}`,
    ...(hub.postal_address ? [hub.postal_address] : []),
  ].join("\n");
}

// --- Helpers ----------------------------------------------------------------

function groupBySection(items: DigestItem[]): Map<DigestSection, DigestItem[]> {
  const out = new Map<DigestSection, DigestItem[]>();
  for (const item of items) {
    const section = sectionOf(item.kind);
    const list = out.get(section) ?? [];
    list.push(item);
    out.set(section, list);
  }
  return out;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(s: string): string {
  return escapeHtml(s);
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max - 1).trimEnd() + "…";
}

/**
 * Format a YYYY-MM-DD meeting date for digest subjects/items. Falls back
 * to the raw string if parsing fails.
 */
function formatMeetingDate(iso: string): string {
  if (!iso) return "(date unknown)";
  const d = iso.includes("T")
    ? new Date(iso)
    : new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** "the Supervisors" (the hub's short form, or derived from its name), else "the governing body". */
function governingBodyRef(): string {
  const short =
    getSettingSync(KEYS.COPY_GOVERNING_BODY_SHORT) || defaultGoverningBodyShort(getSettingSync(KEYS.COPY_GOVERNING_BODY_NAME));
  return short ? `the ${short}` : "the governing body";
}
