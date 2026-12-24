/**
 * Replies to comments (2026-12-24): on an open proposal anyone signed in can
 * answer a comment; the reply shows under it, the proposal's author is marked
 * "Author", and past two replies the rest fold behind "Show N more".
 */

import { test, expect } from "@playwright/test";
import { adminEmailFor, liveProposal, run, session, visitAs } from "./actors";
import { E2E_API_BASE as API } from "./hubApi";

const HUB = "athens";

test("a resident replies to a comment on an open proposal", async ({ page, request }) => {
  const admin = await session(HUB, adminEmailFor(HUB));
  const author = await session(HUB, `replies-author-${run}@example.test`);
  const other = await session(HUB, `replies-other-${run}@example.test`);
  for (const [s, name] of [[author, "Ana Author"], [other, "Ollie Other"]] as const) {
    await request.patch(`${API}/auth/me`, { headers: { Authorization: `Bearer ${s.token}` }, data: { full_name: name } });
  }
  const id = await liveProposal(request, author.token, admin.token, `Skate park replies ${run}`);
  const posted = await request.post(`${API}/process/${id}/input`, {
    headers: { Authorization: `Bearer ${other.token}` },
    data: { body: "Where would the skate park go?" },
  });
  expect(posted.status()).toBe(201);

  await visitAs(page, author.token);
  await page.goto(`/proposal/${id}`);
  const comment = page.locator(".input-item", { hasText: "Where would the skate park go?" });
  await comment.getByRole("button", { name: "Reply" }).click();
  await page.getByLabel("Write a reply").fill("The north corner, by the tennis courts.");
  await page.getByRole("button", { name: "Reply", exact: true }).last().click();

  const replies = page.locator(".input-replies");
  const reply = replies.locator(".input-item", { hasText: "The north corner" });
  await expect(reply).toBeVisible();
  await expect(reply.locator(".creator-author-badge")).toHaveText("Author");
  await expect(comment.locator(".creator-author-badge")).toHaveCount(0);

  // Two more replies: the third folds behind "Show 1 more reply".
  for (const body of ["Doesn't that corner flood?", "Only in spring."]) {
    await request.post(`${API}/process/${id}/input`, {
      headers: { Authorization: `Bearer ${other.token}` },
      data: { body, reply_to: (await posted.json()).id },
    });
  }
  await page.reload();
  await expect(page.getByRole("button", { name: "Show 1 more reply" })).toBeVisible();
  await expect(page.locator(".input-replies .input-item")).toHaveCount(2);
  await page.getByRole("button", { name: "Show 1 more reply" }).click();
  await expect(page.locator(".input-replies .input-item")).toHaveCount(3);
});
