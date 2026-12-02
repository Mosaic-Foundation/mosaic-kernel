import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ModeSection from "./ModeSection";

const setDirty = vi.fn();
const guard = vi.fn();

vi.mock("../../components/HelpButton", () => ({ default: () => null }));
vi.mock("./hubSettingsState", () => ({
  useHubSettings: () => ({
    data: { hub: { mode: "beta", live_approved: true } },
    error: null,
    reload: vi.fn(),
    setDirty,
  }),
  useUnsavedChangesGuard: (on: boolean) => guard(on),
}));
vi.mock("../../services/api", () => ({
  adminGetSettings: () => Promise.resolve({ beta_allowlist: [], waitlist: [] }),
  adminGetSampleContent: vi.fn(),
  adminPatchSettings: vi.fn(),
  adminRequestModeCode: () => Promise.resolve({ message: "Code sent." }),
  adminSetHubMode: vi.fn(),
  adminGetModeReadiness: () =>
    Promise.resolve({
      from: "beta",
      to: "live",
      items: [
        {
          id: "name_and_place",
          title: "The hub's name and place are right",
          detail: "It is called Test Hub.",
          done: false,
          blocking: false,
          accept_label: "They're right",
          link: "/admin/settings/identity",
          link_label: "Identity",
        },
        {
          id: "timezone",
          title: "A time zone",
          detail: "Not confirmed.",
          done: false,
          blocking: true,
          link: "/admin/settings/identity",
          link_label: "Identity → Time zone",
        },
      ],
      consequences: { lines: ["Anyone can sign in."], waitlist_to_tell: 0, waitlist_email: null },
    }),
}));

function section() {
  render(
    <MemoryRouter>
      <ModeSection />
    </MemoryRouter>,
  );
}

const lastGuard = () => guard.mock.calls.at(-1)?.[0];
const dirtyMode = () => setDirty.mock.calls.filter(([s]) => s === "mode").at(-1)?.[1];

beforeEach(() => {
  window.sessionStorage.clear();
  setDirty.mockClear();
  guard.mockClear();
});
afterEach(cleanup);

describe("Settings → Mode, a switch in progress", () => {
  it("picking Live is not an unsaved change: the checklist's links leave without a warning", async () => {
    section();
    fireEvent.click(screen.getByRole("radio", { name: /Live/ }));
    expect(await screen.findByText("Set it in Identity → Time zone")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "They're right" }));
    expect(lastGuard()).toBe(false);
    expect(dirtyMode()).toBe(false);
    // The switch's own button is in the floating bar, as every Save is.
    const bar = screen.getByRole("group", { name: "Make the switch" });
    expect(bar.className).toContain("is-floating");
    expect(screen.getByRole("button", { name: "Email me a code" })).toBeTruthy();
  });

  it("comes back to the same choice and ticks after a trip to another section", async () => {
    section();
    fireEvent.click(screen.getByRole("radio", { name: /Live/ }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "They're right" }));
    cleanup();

    section();
    expect(await screen.findByText("Set it in Identity → Time zone")).toBeTruthy();
    expect((screen.getByRole("radio", { name: /Live/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: "They're right" }) as HTMLInputElement).checked).toBe(true);
  });

  it("forgets the choice on Cancel", async () => {
    section();
    fireEvent.click(screen.getByRole("radio", { name: /Live/ }));
    await screen.findByText("Set it in Identity → Time zone");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    cleanup();

    section();
    expect((screen.getByRole("radio", { name: /Beta/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText("Set it in Identity → Time zone")).toBeNull();
  });
});
