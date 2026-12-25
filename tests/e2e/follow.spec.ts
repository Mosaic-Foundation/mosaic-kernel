/**
 * Following (2026-12-24): someone who hasn't taken part in a proposal sees
 * Follow on its share row; pressing it follows, pressing again stops.
 */

import { test, expect } from "@playwright/test";
import { adminEmailFor, liveProposal, run, session, visitAs } from "./actors";
import { E2E_API_BASE as API } from "./hubApi";

const HUB = "athens";

test("Follow and Unfollow on a proposal's share row", async ({ page, request }) => {
  const admin = await session(HUB, adminEmailFor(HUB));
  const author = await session(HUB, `follow-author-${run}@example.test`);
  const reader = await session(HUB, `follow-reader-${run}@example.test`);
  const id = await liveProposal(request, author.token, admin.token, `Follow e2e ${run}`);
  const state = async () =>
    (await (await request.get(`${API}/process/${id}/follow`, { headers: { Authorization: `Bearer ${reader.token}` } })).json()) as { following: boolean };

  await visitAs(page, reader.token);
  await page.goto(`/proposal/${id}`);
  const btn = page.locator(".process-share-row").getByRole("button", { name: /^Follow(ing)?$/ });
  await expect(btn).toHaveText("Follow");
  await btn.click();
  await expect(btn).toHaveText("Following");
  await expect.poll(async () => (await state()).following).toBe(true);
  await btn.click();
  await expect(btn).toHaveText("Follow");
  await expect.poll(async () => (await state()).following).toBe(false);
});
