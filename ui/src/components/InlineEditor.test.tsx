// @vitest-environment jsdom

import { act, useState, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectivityProvider, createConnectivityStore, type ConnectivityStore } from "@/lib/connectivity";
import { DETACHED_DRAFT_OWNER } from "@/hooks/useDraftOwner";
import { ThemeProvider } from "../context/ThemeContext";
import { InlineEditor } from "./InlineEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STORAGE_KEY = `paperclip:inline-draft:v2:${DETACHED_DRAFT_OWNER}:title`;

describe("InlineEditor restoring a draft after a reload", () => {
  let container: HTMLDivElement;
  let root: Root;
  let store: ConnectivityStore;
  let serverTitle: string;
  let onSave: ReturnType<typeof vi.fn<(value: string) => Promise<void>>>;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    store = createConnectivityStore({ probe: async () => ({ reachable: true, retryAfterMs: null }), browserOnline: true });
    onSave = vi.fn(async (value: string) => { serverTitle = value; });
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, draft: "My title", base: "Old title" }));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    store.dispose();
    vi.useRealTimers();
  });

  function PageWithCachedTitle({ cachedTitle, readServerTitle }: { cachedTitle: string; readServerTitle: () => Promise<string> }) {
    const [title, setTitle] = useState(cachedTitle);
    const readAndCacheTitle = async () => {
      const current = await readServerTitle();
      setTitle(current);
      return current;
    };
    return <InlineEditor value={title} onSave={onSave} draftKey="title" readCurrentValue={readAndCacheTitle} />;
  }

  const render = (cachedTitle: string, readServerTitle = async () => serverTitle) => act(async () => {
    root.render(
      <ConnectivityProvider store={store}>
        <PageWithCachedTitle cachedTitle={cachedTitle} readServerTitle={readServerTitle} />
      </ConnectivityProvider>,
    );
  });
  const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
  const textarea = () => container.querySelector("textarea");
  const type = (text: string) => act(async () => {
    const input = textarea()!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  it("does not save again when the server already accepted the draft", async () => {
    serverTitle = "My title";
    await render("Old title");
    await settle();
    expect(onSave).not.toHaveBeenCalled();
    expect(textarea()).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    // The display region now also renders the hover/focus Edit hint.
    expect(container.textContent).toContain("My title");
  });

  it("saves a draft the server never received, then closes", async () => {
    serverTitle = "Old title";
    await render("Old title");
    await settle();
    expect(onSave.mock.calls).toEqual([["My title"]]);
    expect(serverTitle).toBe("My title");
    expect(textarea()).toBeNull();
  });

  it("keeps the draft and does not overwrite a title someone else changed", async () => {
    serverTitle = "Their title";
    await render("Old title");
    await settle();
    expect(onSave).not.toHaveBeenCalled();
    expect(serverTitle).toBe("Their title");
    expect(textarea()?.value).toBe("My title");
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();
    await act(async () => {
      textarea()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.textContent).toContain("Their title");
  });

  it("keeps an offline draft open until it can be saved", async () => {
    serverTitle = "Old title";
    let offline = true;
    await render("Old title", async () => {
      if (offline) throw new TypeError("Failed to fetch");
      return serverTitle;
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(textarea()?.value).toBe("My title");
    expect(onSave).not.toHaveBeenCalled();
    offline = false;
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(serverTitle).toBe("My title");
    expect(textarea()).toBeNull();
  });

  it("stays open when the person types before the check finishes", async () => {
    serverTitle = "My title";
    let answer!: (value: string) => void;
    await render("Old title", () => new Promise((resolve) => { answer = resolve; }));
    await type("My title, longer");
    await act(async () => { answer(serverTitle); });
    await settle();
    expect(onSave).not.toHaveBeenCalled();
    expect(textarea()?.value).toBe("My title, longer");
    expect(localStorage.getItem(STORAGE_KEY)).toContain("My title, longer");
  });
});

describe("InlineEditor edit affordances (SOF-246)", () => {
  let container: HTMLDivElement;
  let root: Root;
  let store: ConnectivityStore;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    store = createConnectivityStore({ probe: async () => ({ reachable: true, retryAfterMs: null }), browserOnline: true });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    store.dispose();
    vi.useRealTimers();
  });

  type AffordanceProps = Omit<ComponentProps<typeof InlineEditor>, "onSave"> & {
    onSave?: ComponentProps<typeof InlineEditor>["onSave"];
  };
  const render = (props: AffordanceProps) => act(() => {
    const { onSave, ...rest } = props;
    root.render(
      <ThemeProvider>
        <ConnectivityProvider store={store}>
          <InlineEditor onSave={onSave ?? vi.fn(async () => {})} {...rest} />
        </ConnectivityProvider>
      </ThemeProvider>,
    );
  });

  const findHint = () =>
    [...container.querySelectorAll("*")].find((el) => el.textContent?.trim() === "Edit" && el.querySelector("svg")) ?? null;

  const expectAffordance = (display: Element | null) => {
    expect(display).not.toBeNull();
    expect(display!.classList.contains("group")).toBe(true);
    expect(display!.classList.contains("focus-visible:outline-none")).toBe(true);
    expect(display!.classList.contains("focus-visible:ring-2")).toBe(true);
    expect(display!.classList.contains("focus-visible:ring-ring")).toBe(true);
    const hint = findHint();
    expect(hint).not.toBeNull();
    expect(hint!.classList.contains("opacity-0")).toBe(true);
    expect(hint!.classList.contains("group-hover:opacity-100")).toBe(true);
    expect(hint!.classList.contains("group-focus-visible:opacity-100")).toBe(true);
    // No persistent button row: the hint is not a button and display mode renders none.
    expect(container.querySelector("button")).toBeNull();
  };

  it("labels the single-line title region and reveals the Edit hint on hover / focus-visible", () => {
    render({ value: "Ship it", as: "h2", ariaLabel: "Edit task title" });
    const display = container.querySelector('[aria-label="Edit task title"]');
    expect(display?.getAttribute("tabindex")).toBe("0");
    expectAffordance(display);
  });

  it("opens the title editor from the keyboard (Enter) on the display region", () => {
    render({ value: "Ship it", as: "h2", ariaLabel: "Edit task title" });
    const display = container.querySelector('[aria-label="Edit task title"]')!;
    act(() => {
      display.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(container.querySelector("textarea")).not.toBeNull();
  });

  it("opens the title editor from the keyboard (Space) on the display region (AC-10)", () => {
    render({ value: "Ship it", as: "h2", ariaLabel: "Edit task title" });
    const display = container.querySelector('[aria-label="Edit task title"]')!;
    act(() => {
      display.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    });
    expect(container.querySelector("textarea")).not.toBeNull();
  });

  it("opens the description editor from the keyboard (Space) on the display region (AC-10)", () => {
    render({ value: "Do the thing", as: "p", multiline: true, placeholder: "Add a description...", ariaLabel: "Edit task description" });
    const display = container.querySelector('[aria-label="Edit task description"]')!;
    act(() => {
      display.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    });
    // The display region is replaced by the editor surface (rich editor, not
    // necessarily a textarea in jsdom).
    expect(container.querySelector('[role="textbox"][aria-label="Edit task description"]')).toBeNull();
    expect(container.querySelector("textarea, [contenteditable]")).not.toBeNull();
  });

  it("labels the multiline description region and reveals the Edit hint on hover / focus-visible", () => {
    render({ value: "Do the thing", as: "p", multiline: true, placeholder: "Add a description...", ariaLabel: "Edit task description" });
    const display = container.querySelector('[aria-label="Edit task description"]');
    expect(display?.getAttribute("role")).toBe("textbox");
    expect(display?.getAttribute("tabindex")).toBe("0");
    expectAffordance(display);
  });

  it("falls back to the placeholder as the accessible name when no ariaLabel is given", () => {
    render({ value: "Do the thing", as: "p", multiline: true, placeholder: "Add a description..." });
    expect(container.querySelector('[aria-label="Add a description..."]')).not.toBeNull();
  });

  it("Escape still discards a single-line edit and restores the saved value", () => {
    const onSave = vi.fn(async () => {});
    render({ value: "Original", as: "h2", ariaLabel: "Edit task title", onSave });
    const display = container.querySelector('[aria-label="Edit task title"]')!;
    act(() => { display.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const textarea = container.querySelector("textarea")!;
    expect(textarea).not.toBeNull();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "Changed");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector("textarea")).toBeNull();
    expect(container.textContent).toContain("Original");
    expect(onSave).not.toHaveBeenCalled();
  });
});
