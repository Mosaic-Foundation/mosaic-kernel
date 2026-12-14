/**
 * The intro video (copy.intro_video, Adam 2026-12-10), signed out.
 *
 * With the setting empty nothing changes. With a video set: the welcome
 * card and the first-visit pop-up get "Watch the intro video", which opens
 * the video in the one Modal (focus inside, Escape and × close it, closing
 * removes the player, so the video stops); the About box in the right
 * column links to it; the About page embeds it under its heading. YouTube
 * plays from youtube-nocookie.com, which the CSP lets the page frame.
 *
 * The setting is put on the hub-config response in the browser, not in the
 * database, so nothing is left behind. The player's own page may not load
 * (CI's network); the specs look only at the hub's side of the frame.
 */

import { test, expect, type Page } from "@playwright/test";

const VIDEO = "https://youtu.be/aqz-KE-bpKQ";
const EMBED = /^https:\/\/www\.youtube-nocookie\.com\/embed\/aqz-KE-bpKQ\?/;
const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 375, height: 812 };

async function withVideo(page: Page, { video = VIDEO, seenIntro = true, layout = "" } = {}) {
  await page.route("**/api/hub-config*", async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    if (video) json.settings["copy.intro_video"] = video;
    // The live front door: the visitor's pop-up, not the private-beta dialog.
    json.hub.mode = "live";
    if (layout) json.settings["nav.layout"] = layout;
    await route.fulfill({ response: res, json });
  });
  // The players answer with an empty page: only the frame's address is checked.
  await page.route(/youtube-nocookie\.com|player\.vimeo\.com/, (route) => route.fulfill({ status: 200, body: "" }));
  if (seenIntro) await page.addInitScript(() => localStorage.setItem("seen_intro_popup", "true"));
}

test.describe("Intro video", () => {
  test("with no video set, no Watch control and no player appear", async ({ page }) => {
    await withVideo(page, { video: "", seenIntro: false });
    await page.goto("/");
    await expect(page.locator("dialog.intro-popup[open]")).toBeVisible();
    await expect(page.getByText("Watch the intro video")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.goto("/about");
    // The page's heading: the shared About text opens with "#", Athens's own with "##".
    await expect(page.locator(".legal-prose > :is(h1, h2)").first()).toBeVisible();
    await expect(page.locator("iframe")).toHaveCount(0);
  });

  for (const [name, size] of [["wide", WIDE], ["phone", PHONE]] as const) {
    test(`welcome card opens the video in a dialog that Escape closes (${name})`, async ({ page }) => {
      await page.setViewportSize(size);
      await withVideo(page);
      await page.goto("/");
      const watch = page.locator(".welcome-banner").getByRole("button", { name: "Watch the intro video" });
      await watch.click();
      const dialog = page.locator("dialog.intro-video-modal[open]");
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("iframe")).toHaveAttribute("src", EMBED);
      await expect(page.getByRole("button", { name: "Close the video" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog.intro-video-modal")).toHaveCount(0);
      await expect(page.locator("iframe")).toHaveCount(0);
      await expect(watch).toBeFocused();

      await watch.click();
      await page.getByRole("button", { name: "Close the video" }).click();
      await expect(page.locator("iframe")).toHaveCount(0);
    });
  }

  test("the first-visit pop-up offers the video", async ({ page }) => {
    await withVideo(page, { seenIntro: false });
    await page.goto("/");
    const popup = page.locator("dialog.intro-popup[open]");
    await popup.getByRole("button", { name: "Watch the intro video" }).click();
    await expect(page.locator("dialog.intro-video-modal[open] iframe")).toHaveAttribute("src", EMBED);
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });

  test("the About box links to it, beside About this hub", async ({ page }) => {
    await page.setViewportSize(WIDE);
    await withVideo(page, { layout: "three_columns" });
    await page.goto("/");
    const actions = page.locator(".aside-about-actions");
    await expect(actions.getByRole("link", { name: "About this hub" })).toBeVisible();
    await actions.getByRole("button", { name: "Watch the intro video" }).click();
    await expect(page.locator("dialog.intro-video-modal[open] iframe")).toHaveAttribute("src", EMBED);
  });

  test("the About page embeds it under its heading", async ({ page }) => {
    await withVideo(page);
    await page.goto("/about");
    const first = page.locator(".legal-prose > *");
    await expect(first.nth(1)).toHaveClass(/about-intro-video/);
    expect(await first.nth(0).evaluate((e) => e.tagName)).toMatch(/^H[12]$/);
    await expect(page.locator(".about-intro-video iframe")).toHaveAttribute("src", EMBED);
    // Not autoplaying on a page the visitor only opened.
    await expect(page.locator(".about-intro-video iframe")).not.toHaveAttribute("src", /autoplay/);
  });
});
