import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import MarkdownTextarea from "../MarkdownTextarea";
import { normalizeHref } from "./markdownBridge";

// jsdom has no matchMedia: a computer-width screen.
beforeAll(() => {
  window.matchMedia ??= ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList);
});

type ValueEl = HTMLElement & { value: string };

async function field(id = "draft-description"): Promise<ValueEl> {
  await waitFor(() => expect(document.getElementById(id)).not.toBeNull(), { timeout: 5000 });
  return document.getElementById(id) as ValueEl;
}

describe("MarkdownTextarea, edited as it will look", () => {
  it("shows formatting, not marks, and has no Preview to flip to", async () => {
    render(<MarkdownTextarea id="draft-description" defaultValue={"Some **bold** words\n\n- one\n- two"} />);
    const el = await field();
    expect(el.querySelector("strong")?.textContent).toBe("bold");
    expect(el.querySelectorAll("li")).toHaveLength(2);
    expect(el.textContent).not.toContain("**");
    expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
  });

  it("reads back exactly what it was given until someone edits it", async () => {
    const text = "* old style bullet\n* kept as written";
    render(<MarkdownTextarea id="draft-description" defaultValue={text} />);
    expect((await field()).value).toBe(text);
  });

  it("reports an edit as Markdown through onChange, as a textarea would", async () => {
    const onChange = vi.fn();
    render(<MarkdownTextarea id="draft-description" defaultValue="What we need" onChange={onChange} />);
    const el = await field();
    act(() => el.focus());
    fireEvent.click(screen.getByRole("button", { name: "Section" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const event = onChange.mock.calls.at(-1)![0];
    expect(event.target.value).toBe("**What we need**");
    expect(event.target.id).toBe("draft-description");
  });

  it("takes text written in by id (the assistant's Apply) without counting it as typing", async () => {
    const onChange = vi.fn();
    render(<MarkdownTextarea id="draft-description" defaultValue="" onChange={onChange} />);
    const el = await field();
    act(() => {
      el.value = "Applied **text**";
    });
    expect(el.querySelector("strong")?.textContent).toBe("text");
    expect(el.value).toBe("Applied **text**");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("follows a controlled value (a form clearing it after posting)", async () => {
    const { rerender } = render(<MarkdownTextarea id="update" value="An update" onChange={() => {}} />);
    const el = await field("update");
    expect(el.textContent).toBe("An update");
    rerender(<MarkdownTextarea id="update" value="" onChange={() => {}} />);
    await waitFor(() => expect(el.textContent).toBe(""));
  });

  it("is a labelled multi-line text box", async () => {
    render(
      <>
        <label htmlFor="draft-description">Description</label>
        <MarkdownTextarea id="draft-description" defaultValue="" placeholder="What is it about?" />
      </>,
    );
    await field();
    const box = screen.getByRole("textbox", { name: "Description" });
    expect(box.getAttribute("aria-multiline")).toBe("true");
    expect(box.getAttribute("aria-placeholder")).toBe("What is it about?");
  });

  it("can't be edited while disabled", async () => {
    render(<MarkdownTextarea id="draft-description" defaultValue="x" disabled />);
    const el = await field();
    await waitFor(() => expect(el.getAttribute("contenteditable")).toBe("false"));
    expect(el.getAttribute("aria-disabled")).toBe("true");
    expect((screen.getByRole("button", { name: "Bold" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("normalizeHref", () => {
  it.each([
    ["example.org", "https://example.org"],
    ["https://example.org/a", "https://example.org/a"],
    ["someone@example.org", "mailto:someone@example.org"],
    ["https://", ""],
    ["  ", ""],
  ])("%s → %s", (raw, out) => {
    expect(normalizeHref(raw)).toBe(out);
  });
});
