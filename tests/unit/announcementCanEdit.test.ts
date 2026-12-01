// Who may edit an announcement (packages/civic.announcement/lifecycle.ts;
// Adam, 2026-12-01): its author; an admin on a post made as "Admin"; nobody
// else on an official's post, admins included.

import { describe, expect, it } from "vitest";
import { canEdit } from "../../packages/civic.announcement/lifecycle.js";

const post = (author_id: string, author_role: string) => ({ author_id, author_role }) as never;

describe("canEdit (announcements)", () => {
  it("its author always may", () => {
    expect(canEdit(post("u_off", "Board of Supervisors"), "u_off", "author")).toBe(true);
    expect(canEdit(post("u_adm", "Admin"), "u_adm", "admin")).toBe(true);
  });
  it("an admin may edit any post made as Admin", () => {
    expect(canEdit(post("u_adm", "Admin"), "u_other_admin", "admin")).toBe(true);
  });
  it("an admin may not edit an official's post", () => {
    expect(canEdit(post("u_off", "Board of Supervisors"), "u_adm", "admin")).toBe(false);
  });
  it("an official may not edit someone else's", () => {
    expect(canEdit(post("u_adm", "Admin"), "u_off", "author")).toBe(false);
    expect(canEdit(post("u_off2", "Treasurer"), "u_off", "author")).toBe(false);
  });
});
