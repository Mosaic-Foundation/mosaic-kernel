// The email to a hub's admins when a roundup is ready: the link, the text to
// paste, and the places to share it to, each a link. One email per admin,
// through the hub's guarded mailer (a beta hub's mode rules apply).

import { sendEmail, unsentReason } from "../../src/sdk/index.js";
import { countsLine, type Place, type RoundupSections } from "./build.js";

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export interface ReadyEmail {
  subject: string;
  html: string;
  text: string;
}

/** The email. Pure. */
export function readyEmail(opts: {
  hubName: string;
  pageUrl: string;
  sections: RoundupSections;
  shareText: string;
  places: readonly Place[];
}): ReadyEmail {
  const { hubName, pageUrl, places } = opts;
  const subject = `${hubName}: this roundup is ready to share`;
  const counts = countsLine(opts.sections);
  const placesText = places.length
    ? ["Places to share it:", ...places.map((p) => `- ${p.name}${p.url ? `: ${p.url}` : ""}`)].join("\n")
    : "Add the Facebook groups and other places you share it to in Settings > Plugins > Roundup, and they'll be listed here.";
  const text = [
    `A new roundup for ${hubName} is ready: ${counts}.`,
    `See it, copy the text and tick off where you've shared it: ${pageUrl}`,
    "Text to paste:",
    opts.shareText,
    placesText,
  ].join("\n\n");
  const placesHtml = places.length
    ? `<p><strong>Places to share it</strong></p><ul>${places
        .map((p) => `<li>${p.url ? `<a href="${esc(p.url)}">${esc(p.name)}</a>` : esc(p.name)}</li>`)
        .join("")}</ul>`
    : `<p>Add the Facebook groups and other places you share it to in Settings &gt; Plugins &gt; Roundup, and they'll be listed here.</p>`;
  const html = [
    `<p>A new roundup for ${esc(hubName)} is ready: ${esc(counts)}.</p>`,
    `<p><a href="${esc(pageUrl)}">Open the roundup</a> to copy the text and tick off where you've shared it.</p>`,
    `<p><strong>Text to paste</strong></p>`,
    `<pre style="white-space:pre-wrap;font-family:inherit;background:#f5f5f5;padding:12px;border-radius:6px;">${esc(opts.shareText)}</pre>`,
    placesHtml,
  ].join("\n");
  return { subject, html, text };
}

/** What the mailer says when no transport is set up (a laptop): the email is logged instead. */
const KEYLESS = "RESEND_API_KEY is not configured";

/** Send it to each admin; how many it went to. */
export async function sendReadyEmail(to: readonly string[], email: ReadyEmail): Promise<number> {
  let sent = 0;
  for (const address of to) {
    const result = await sendEmail({ to: address, subject: email.subject, html: email.html, text: email.text });
    if (result.sent) sent++;
    else if (result.error === KEYLESS) {
      console.log(`---- [roundup] RESEND_API_KEY unset — logging email ----\nTo: ${address}\nSubject: ${email.subject}\n\n${email.text}\n---- end ----`);
    } else console.warn(`[roundup] could not email ${address}: ${unsentReason(result)}`);
  }
  return sent;
}
