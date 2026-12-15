import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import PageErrorBoundary from "./PageErrorBoundary";
import { isChunkLoadError } from "../services/staleChunk";

vi.mock("../services/errorReporter", () => ({ reportClientError: vi.fn() }));

function Throws({ error }: { error: Error }): never {
  throw error;
}

const reload = vi.fn();

beforeEach(() => {
  window.sessionStorage.clear();
  reload.mockReset();
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, reload } });
  // React logs every caught error; the tests expect them.
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("isChunkLoadError", () => {
  it("knows each browser's wording for missing page code", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://x/assets/NewProject-abc.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("error loading dynamically imported module: https://x/assets/a.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("Unable to preload CSS for /assets/a.css"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'title')"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });
});

describe("PageErrorBoundary", () => {
  it("shows Reload, not a blank page, when a page throws while drawing", () => {
    render(
      <PageErrorBoundary>
        <Throws error={new TypeError("Cannot read properties of undefined")} />
      </PageErrorBoundary>,
    );
    expect(screen.getByRole("alert").textContent).toContain("This page didn't load");
    screen.getByRole("button", { name: "Reload" }).click();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads by itself once when the page's code is gone after a release", () => {
    render(
      <PageErrorBoundary>
        <Throws error={new TypeError("Failed to fetch dynamically imported module: /assets/NewProject-abc.js")} />
      </PageErrorBoundary>,
    );
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not reload again within 30 seconds: it shows Reload instead", () => {
    window.sessionStorage.setItem("civic:stale-chunk-reload", String(Date.now()));
    render(
      <PageErrorBoundary>
        <Throws error={new TypeError("Failed to fetch dynamically imported module: /assets/NewProject-abc.js")} />
      </PageErrorBoundary>,
    );
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("draws the next page after a navigation", () => {
    const { rerender } = render(
      <PageErrorBoundary resetKey="/a">
        <Throws error={new Error("boom")} />
      </PageErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    rerender(
      <PageErrorBoundary resetKey="/b">
        <p>Next page</p>
      </PageErrorBoundary>,
    );
    expect(screen.getByText("Next page")).toBeTruthy();
  });
});
