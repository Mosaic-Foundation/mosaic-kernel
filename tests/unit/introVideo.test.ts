// The intro video's address reader (src/shared/introVideo.ts): what an admin
// may paste, what is refused, and the privacy-friendly embed it becomes.

import { describe, expect, it } from "vitest";
import { introVideoEmbedUrl, parseIntroVideo } from "../../src/shared/introVideo.js";
import { validateSettingsWrite } from "../../src/models/hubSettingsWrite.js";

describe("parseIntroVideo", () => {
  it.each([
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s&list=PL123",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?si=abc",
    "youtu.be/dQw4w9WgXcQ",
    "https://www.youtube.com/embed/dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/live/dQw4w9WgXcQ",
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    "  https://youtu.be/dQw4w9WgXcQ  ",
  ])("reads YouTube %s", (url) => {
    expect(parseIntroVideo(url)).toEqual({ provider: "youtube", id: "dQw4w9WgXcQ" });
  });

  it.each([
    ["https://vimeo.com/76979871", { provider: "vimeo", id: "76979871" }],
    ["https://vimeo.com/76979871/8272103f6e", { provider: "vimeo", id: "76979871", hash: "8272103f6e" }],
    ["https://player.vimeo.com/video/76979871?h=8272103f6e", { provider: "vimeo", id: "76979871", hash: "8272103f6e" }],
    ["https://player.vimeo.com/video/76979871", { provider: "vimeo", id: "76979871" }],
    ["https://vimeo.com/channels/staffpicks/76979871", { provider: "vimeo", id: "76979871" }],
  ])("reads Vimeo %s", (url, want) => {
    expect(parseIntroVideo(url)).toEqual(want);
  });

  it.each([
    "",
    "not a url",
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/channel/UCabc",
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "javascript:alert(1)//youtu.be/dQw4w9WgXcQ",
    "https://vimeo.com/about",
    "ftp://youtu.be/dQw4w9WgXcQ",
  ])("refuses %s", (url) => {
    expect(parseIntroVideo(url)).toBeNull();
  });
});

describe("introVideoEmbedUrl", () => {
  it("plays YouTube from the no-cookie player", () => {
    expect(introVideoEmbedUrl({ provider: "youtube", id: "dQw4w9WgXcQ" })).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&playsinline=1",
    );
  });

  it("plays Vimeo with do-not-track, keeping an unlisted hash", () => {
    expect(introVideoEmbedUrl({ provider: "vimeo", id: "76979871", hash: "8272103f6e" }, { autoplay: true })).toBe(
      "https://player.vimeo.com/video/76979871?dnt=1&h=8272103f6e&autoplay=1",
    );
  });
});

describe("copy.intro_video on save", () => {
  it("keeps a video address as pasted, and empty as empty", () => {
    expect(validateSettingsWrite("copy", { "copy.intro_video": " https://youtu.be/dQw4w9WgXcQ " })).toEqual({
      ok: true,
      section: "copy",
      entries: [{ key: "copy.intro_video", value: "https://youtu.be/dQw4w9WgXcQ" }],
    });
    expect(validateSettingsWrite("copy", { "copy.intro_video": "" })).toMatchObject({ ok: true, entries: [{ value: "" }] });
  });

  it("refuses an address that is not a YouTube or Vimeo video", () => {
    expect(validateSettingsWrite("copy", { "copy.intro_video": "https://example.com/video.mp4" })).toMatchObject({
      ok: false,
      error: expect.stringContaining("YouTube or Vimeo"),
    });
  });
});
