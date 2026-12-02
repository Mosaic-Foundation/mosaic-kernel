import { describe, expect, it } from "vitest";
import { renderHubOpenEmail } from "../../src/services/waitlistOpen.js";

describe("the waitlist's hub-is-open email", () => {
  const email = renderHubOpenEmail("Floyd Civic Hub", "https://floyd.civic.social");

  it("says the hub is open and links to it", () => {
    expect(email.subject).toBe("Floyd Civic Hub is open");
    expect(email.text).toContain("Floyd Civic Hub is open, and you can sign in now with your email address.");
    expect(email.text).toContain("https://floyd.civic.social");
    expect(email.html).toContain('href="https://floyd.civic.social"');
  });

  it("hopes it is of value and asks for feedback, without a cold notice", () => {
    expect(email.text).toContain("We hope Floyd Civic Hub is of value to you and to the community.");
    expect(email.text).toContain("Feedback button");
    expect(email.text).toContain("You're receiving this email because you joined the hub's waitlist.");
    expect(email.text).not.toMatch(/won't get another|anyone can sign in/i);
  });

  it("escapes the hub name in the HTML", () => {
    expect(renderHubOpenEmail("A <b> & Co", "https://x.test").html).not.toContain("<b>");
  });
});
