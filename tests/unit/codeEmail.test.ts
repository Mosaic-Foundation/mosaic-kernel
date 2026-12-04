import { describe, expect, it } from "vitest";
import { renderCodeEmail, signInSubject } from "../../src/modules/civic.auth/otp.js";

// The code email (sign-in slice, 2026-10-14): phones offer the code above the
// keyboard when it sits on a line of its own after the words "code" and "is";
// the "Sign in" link is the same code as a button.

describe("the code email", () => {
  const link = "https://example.civic.social/sign-in#t=abc_DEF-123";
  const withLink = renderCodeEmail("482913", "Example Civic Hub", undefined, undefined, link);

  it("puts the code on a line of its own in the text part, after the different-device line", () => {
    const lines = withLink.text.split("\n");
    const at = lines.indexOf("482913");
    expect(at).toBeGreaterThan(0);
    expect(lines[at - 2]).toBe("On a different device? Enter this code there:");
    expect(lines[at - 1]).toBe("");
  });

  it("reads as one thing: heading names the hub, the button comes before the code, no big code box", () => {
    expect(withLink.html).toContain("Sign in to the Example Civic Hub</h1>");
    expect(withLink.text.split("\n")[0]).toBe("Sign in to the Example Civic Hub");
    expect(withLink.html.indexOf(">Sign in</a>")).toBeLessThan(withLink.html.indexOf("482913"));
    expect(withLink.text.indexOf("Sign in:")).toBeLessThan(withLink.text.indexOf("482913"));
    expect(withLink.html).not.toContain("background: #f3f4f6");
    expect(withLink.html).not.toContain("Or enter this code");
    expect(withLink.html).toContain("This code expires in 10 minutes.");
    expect(withLink.text).toContain("This code expires in 10 minutes.");
  });

  it("puts the code first in the sign-in subject", () => {
    expect(signInSubject("482913", "Example Civic Hub")).toBe("482913 is your Example Civic Hub sign-in code");
  });

  it("keeps the step-up code email as it was: the code is the whole email", () => {
    const stepUp = renderCodeEmail("482913", "Example Civic Hub", "confirm your change", "Your code to confirm a change");
    expect(stepUp.html).toContain("Your code to confirm a change</h1>");
    expect(stepUp.html).toContain("background: #f3f4f6");
    const lines = stepUp.text.split("\n");
    expect(lines[lines.indexOf("482913") - 2]).toMatch(/Your code is:$/);
  });

  it("and in its own block in the HTML", () => {
    expect(withLink.html).toMatch(/<p[^>]*>482913<\/p>/);
  });

  it("has a Sign in button for the link, and the link in the text part", () => {
    expect(withLink.html).toContain(`href="${link}"`);
    expect(withLink.html).toContain(">Sign in</a>");
    expect(withLink.text).toContain(`Sign in: ${link}`);
  });

  it("has no link when none is given (step-up codes, the console, the start page)", () => {
    const plain = renderCodeEmail("482913", "Civic Social console", "finish signing in");
    expect(plain.html).not.toContain("Sign in</a>");
    expect(plain.text).not.toContain("http");
    expect(plain.text.split("\n")).toContain("482913");
  });
});
