// Telling the waitlist the hub is open (leaving-demo slice, 2026-10-15).
//
// The waitlist form promises "We'll email you when access opens up". Until
// this, nothing did. On the switch to live, with its box ticked (the default,
// Adam 2026-10-15: these people asked to be told), every waitlist entry not yet
// told gets one short email, and told_open_at records it, so nobody is told
// twice: switching live → beta → live again tells only people who joined in
// between.
//
// Sent with purpose "hub_open" because the request's settings snapshot was read
// before the mode changed, so the mail guard still sees a beta hub (as for
// admin_invite, src/services/mailGuard.ts). The caller sends only after the
// switch to live has been written.

import { forHub } from "../db/forHub.js";
import { currentHubId } from "../config/hubContext.js";
import { readAll } from "../db/readAll.js";
import { sendEmail } from "../utils/email.js";
import { uiBaseUrl } from "../utils/baseUrl.js";
import { hubDisplayNameSync } from "./hubSettings.js";
import { currentSender } from "./emailSender.js";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The email. Pure; tested directly. Warm, not a notice (Adam, 2026-12-02): it
 * says the hub is open, hopes it is of value, and asks for ideas and bugs
 * through the Feedback button in the hub's header.
 */
export function renderHubOpenEmail(hubName: string, url: string): { subject: string; html: string; text: string } {
  const subject = `${hubName} is open`;
  const opening = `Good news: ${hubName} is open, and you can sign in now with your email address.`;
  const hope = `We hope ${hubName} is of value to you and to the community.`;
  const ask =
    "If there's a topic or feature you'd like to see added, or a bug that needs fixing, please let us know with the Feedback button at the top of any page.";
  const why = "You're receiving this email because you joined the hub's waitlist.";
  const text = `${opening}\n\n${url}\n\n${hope}\n\n${ask}\n\n${why}`;
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1f2937;">
      <h1 style="font-size:18px;font-weight:600;margin:0 0 12px;color:#1e3a5f;">${escapeHtml(hubName)} is open</h1>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">${escapeHtml(opening)}</p>
      <p style="margin:0 0 24px;"><a href="${escapeHtml(url)}" style="display:inline-block;background:#1e3a5f;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600;">Go to ${escapeHtml(hubName)}</a></p>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">${escapeHtml(hope)}</p>
      <p style="margin:0 0 24px;font-size:15px;line-height:1.5;">${escapeHtml(ask)}</p>
      <p style="margin:0;color:#9ca3af;font-size:12px;">${escapeHtml(why)}</p>
    </div>`;
  return { subject, html, text };
}

/** The email as the waitlist would get it now: this hub's name and address. */
function currentHubOpenEmail(): { subject: string; html: string; text: string } {
  return renderHubOpenEmail(hubDisplayNameSync(), uiBaseUrl());
}

/**
 * What the go-live warning shows before the switch (Adam, 2026-12-02: warn the
 * admin about everything going live does, the waitlist email included, and show
 * its words). The From line is the sender the email goes out as; null when the
 * deployment has no sender to name.
 */
export interface HubOpenEmailPreview {
  from: string | null;
  subject: string;
  text: string;
}

export function hubOpenEmailPreview(): HubOpenEmailPreview {
  const { subject, text } = currentHubOpenEmail();
  let from: string | null = null;
  try {
    from = currentSender().from || null;
  } catch {
    from = null;
  }
  return { from, subject, text };
}

export interface WaitlistToldResult {
  told: number;
  failed: number;
}

/** Email everyone on the waitlist not yet told, and mark them. Best-effort per address. */
export async function tellWaitlistHubIsOpen(): Promise<WaitlistToldResult> {
  const db = forHub(currentHubId());
  const rows = await readAll((from, to) =>
    db
      .from("waitlist")
      .select<{ email: string }>("email")
      .is("told_open_at", null)
      .order("email", { ascending: true })
      .range(from, to),
  );
  const message = currentHubOpenEmail();
  let told = 0;
  let failed = 0;
  for (const { email } of rows) {
    const result = await sendEmail({ to: email, ...message, purpose: "hub_open" });
    // Keyless local development logs instead of sending; that still counts as
    // told, or a local run would offer to tell the same people forever.
    const keyless = result.error === "RESEND_API_KEY is not configured";
    if (keyless) console.log(`---- [hub-open] RESEND_API_KEY unset — logging email ----\nTo: ${email}\nSubject: ${message.subject}\n\n${message.text}\n---- end ----`);
    if (result.sent || keyless) {
      await db.from("waitlist").update({ told_open_at: new Date().toISOString() }).eq("email", email).is("told_open_at", null);
      told += 1;
    } else {
      failed += 1;
      console.warn(`[waitlist] could not tell ${email} the hub is open: ${result.error ?? result.held_back_reason ?? "unknown"}`);
    }
  }
  return { told, failed };
}
