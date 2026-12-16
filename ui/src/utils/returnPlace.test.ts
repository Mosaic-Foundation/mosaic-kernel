import { describe, it, expect } from "vitest";
import { returnFrom, returnFromLink, withReturn } from "./returnPlace";

describe("returnFrom / returnFromLink", () => {
  it("reads a local page from ?return=", () => {
    expect(returnFrom("?return=%2Fdeliberations%2Fabc")).toBe("/deliberations/abc");
    expect(returnFromLink("?return=%2Fvotes%2F7%3Ftab%3Dresults")).toBe("/votes/7?tab=results");
  });

  it("ignores other sites, home and the sign-in page", () => {
    expect(returnFrom("?return=https%3A%2F%2Fevil.example")).toBeNull();
    expect(returnFrom("?return=%2F%2Fevil.example")).toBeNull();
    expect(returnFrom("?return=%2F")).toBeNull();
    expect(returnFrom("?return=%2Fsign-in")).toBeNull();
    expect(returnFrom("")).toBeNull();
    expect(returnFromLink("")).toBe("/");
  });
});

describe("withReturn", () => {
  it("adds the page they were on", () => {
    expect(withReturn("/welcome", "/deliberations/abc")).toBe("/welcome?return=%2Fdeliberations%2Fabc");
  });

  it("adds nothing from home, or from the page itself", () => {
    expect(withReturn("/welcome", "/")).toBe("/welcome");
    expect(withReturn("/about", "/about")).toBe("/about");
  });
});
