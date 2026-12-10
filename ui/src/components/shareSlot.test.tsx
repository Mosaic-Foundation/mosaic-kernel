import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { ShareSlotProvider } from "./shareSlot";
import ShareButton from "./ShareButton";

const request = vi.fn();
vi.mock("../services/http", () => ({
  request: (...args: unknown[]) => request(...args),
  onWrite: () => () => {},
}));
vi.mock("./MastodonShare", () => ({ default: () => null }));

type Entry = string | { pathname: string; search?: string; state?: unknown };

function at(type: string, page: ReactNode, share?: "own", entry: Entry = "/events/proc_1") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path="/events/:id"
          element={
            <ShareSlotProvider type={type} share={share}>
              {page}
            </ShareSlotProvider>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const rows = () => document.querySelectorAll(".share-row");

describe("the framework's share row", () => {
  beforeEach(() => {
    request.mockReset();
    request.mockResolvedValue({ title: "Monster Mash" });
  });

  it("is drawn above a page that has none, asking the link preview's answer", async () => {
    at("civic.event", <p>The event</p>);
    await screen.findByTestId("framework-share-row");
    expect(rows()).toHaveLength(1);
    expect(request).toHaveBeenCalledWith("GET", "/share/meta?page=%2Fevents%2Fproc_1");
    const row = screen.getByTestId("framework-share-row");
    expect(row.nextElementSibling?.textContent).toBe("The event");
  });

  it("stands down for a page that draws its own", async () => {
    at("example.later", <ShareButton title="Own" />);
    await waitFor(() => expect(request).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId("framework-share-row")).toBeNull();
    expect(rows()).toHaveLength(1);
  });

  it("is not drawn for a type that decides its own sharing", async () => {
    at("example.later", <p>Closed vote</p>, "own");
    at("civic.vote", <p>Closed vote</p>);
    await new Promise((r) => setTimeout(r, 30));
    expect(request).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(0);
  });

  it("is not drawn for a page that is not shareable", async () => {
    request.mockRejectedValue(Object.assign(new Error("Not shareable"), { status: 404 }));
    at("civic.event", <p>A draft</p>);
    await waitFor(() => expect(request).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(rows()).toHaveLength(0);
  });
});

function Where() {
  const loc = useLocation();
  return <span data-testid="where">{`${loc.pathname}${loc.search}|${JSON.stringify(loc.state)}`}</span>;
}

describe("arriving to share (2026-12-10)", () => {
  beforeEach(() => {
    // jsdom lays nothing out: the row counts as in view and uncovered.
    document.elementFromPoint = (() => document.querySelector(".share-row")) as typeof document.elementFromPoint;
    request.mockReset();
    request.mockResolvedValue({ title: "Monster Mash" });
    localStorage.clear();
  });

  it("points the framework's row out for someone who just published it, then drops the marker", async () => {
    at("civic.event", <Where />, undefined, { pathname: "/events/proc_1", state: { justPublished: true } });
    expect(await screen.findByText("It's live. Share it so neighbors can find it.")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("/events/proc_1|null");
  });

  it("points a page's own row out when opened from the email's Share it", async () => {
    at("civic.proposal", <><ShareButton title="Own" processId="proc_1" /><Where /></>, undefined, {
      pathname: "/events/proc_1",
      search: "?share=1",
    });
    expect(await screen.findByText("It's live. Share it so neighbors can find it.")).toBeTruthy();
    // Dropped, so the link that is shared on is the plain page.
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/events/proc_1|null"));
  });

  it("says nothing on an ordinary visit", async () => {
    at("civic.event", <Where />);
    await screen.findByTestId("framework-share-row");
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText("It's live. Share it so neighbors can find it.")).toBeNull();
  });
});
