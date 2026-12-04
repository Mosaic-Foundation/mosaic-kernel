import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { ShareSlotProvider } from "./shareSlot";
import ShareButton from "./ShareButton";

const request = vi.fn();
vi.mock("../services/http", () => ({
  request: (...args: unknown[]) => request(...args),
  onWrite: () => () => {},
}));
vi.mock("./MastodonShare", () => ({ default: () => null }));

function at(type: string, page: ReactNode, share?: "own") {
  return render(
    <MemoryRouter initialEntries={["/events/proc_1"]}>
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
