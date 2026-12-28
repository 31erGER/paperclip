// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { StatusIcon } from "./StatusIcon";

async function renderStatusIcon(props: Parameters<typeof StatusIcon>[0]) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<StatusIcon {...props} />));
  return { host, root };
}

it("gives the showLabel status trigger a >=44px touch target and a visible --ring focus ring (AC-9, AC-10)", async () => {
  const { host, root } = await renderStatusIcon({ status: "backlog", onChange: vi.fn(), showLabel: true });
  try {
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label^="Change status"]')!;
    expect(trigger).toBeTruthy();
    expect(trigger.classList.contains("min-h-(--sz-44px)")).toBe(true);
    expect(trigger.classList.contains("focus-visible:outline-none")).toBe(true);
    expect(trigger.classList.contains("focus-visible:ring-2")).toBe(true);
    expect(trigger.classList.contains("focus-visible:ring-ring")).toBe(true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("gives the icon status trigger a >=44px touch target with a visible --ring focus ring (AC-9, AC-10)", async () => {
  const { host, root } = await renderStatusIcon({ status: "backlog", onChange: vi.fn() });
  try {
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label^="Change status"]')!;
    expect(trigger).toBeTruthy();
    expect(trigger.classList.contains("min-h-(--sz-44px)")).toBe(true);
    expect(trigger.classList.contains("min-w-(--sz-44px)")).toBe(true);
    expect(trigger.classList.contains("focus-visible:ring-ring")).toBe(true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it.each(["in_review", "in_progress"])("animates only the current in-progress glyph when picking a status from %s", async (status) => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<StatusIcon status={status} onChange={vi.fn()} />));
    const trigger = host.querySelector("button")!;
    await act(async () => trigger.click());

    const option = document.querySelector('[role="dialog"] svg[aria-label="In Progress"]');
    expect(option).toBeTruthy();
    const isInProgress = status === "in_progress";
    expect(option!.classList.contains("motion-safe:animate-spin")).toBe(isInProgress);
    expect(trigger.querySelector("svg")!.classList.contains("motion-safe:animate-spin")).toBe(isInProgress);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
