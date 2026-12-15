import { describe, it, expect, vi } from "vitest";

// The code email's "Sign in" link brings the person back to the page they
// asked for the code on (Adam, 2026-12-15), and never anywhere else.

vi.mock("../../src/utils/baseUrl.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/utils/baseUrl.js")>();
  return { ...actual, uiBaseUrl: () => "https://floyd.example" };
});

const { signInLink, signInReturnPath } = await import("../../src/modules/civic.auth/index.js");

describe("signInReturnPath", () => {
  it("keeps a page on this hub, with its query", () => {
    expect(signInReturnPath("/deliberations/abc-123")).toBe("/deliberations/abc-123");
    expect(signInReturnPath("/votes/7?tab=results")).toBe("/votes/7?tab=results");
  });

  it("drops the hash", () => {
    expect(signInReturnPath("/proposals/9#comments")).toBe("/proposals/9");
  });

  it("refuses anything that is not a local path", () => {
    for (const bad of ["https://evil.example/x", "//evil.example", "/\\evil.example", "evil", "", "   ", 42, null, undefined, {}]) {
      expect(signInReturnPath(bad)).toBeNull();
    }
  });

  it("refuses spaces, control characters and very long paths", () => {
    expect(signInReturnPath("/a b")).toBeNull();
    expect(signInReturnPath("/a\nb")).toBeNull();
    expect(signInReturnPath(`/${"a".repeat(600)}`)).toBeNull();
  });

  it("treats home and the sign-in page as nowhere to come back to", () => {
    expect(signInReturnPath("/")).toBeNull();
    expect(signInReturnPath("/sign-in")).toBeNull();
    expect(signInReturnPath("/sign-in?return=/x")).toBeNull();
  });
});

describe("signInLink", () => {
  it("carries the page in ?return=, the token after #", () => {
    expect(signInLink("tok", "/deliberations/abc?x=1")).toBe(
      "https://floyd.example/sign-in?return=%2Fdeliberations%2Fabc%3Fx%3D1#t=tok",
    );
  });

  it("is the plain link without a page, or with one it refuses", () => {
    expect(signInLink("tok")).toBe("https://floyd.example/sign-in#t=tok");
    expect(signInLink("tok", "https://evil.example")).toBe("https://floyd.example/sign-in#t=tok");
  });
});
