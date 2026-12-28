// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PriorityIcon } from "./PriorityIcon";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function renderPriorityIcon(props: Parameters<typeof PriorityIcon>[0]) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<PriorityIcon {...props} />));
  return { host, root };
}

it("gives the showLabel priority trigger a >=44px touch target and a visible --ring focus ring (AC-9, AC-10)", async () => {
  const { host, root } = await renderPriorityIcon({ priority: "high", onChange: vi.fn(), showLabel: true });
  try {
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label^="Change priority"]')!;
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

it("gives the icon priority trigger a >=44px touch target with a visible --ring focus ring (AC-9, AC-10)", async () => {
  const { host, root } = await renderPriorityIcon({ priority: "high", onChange: vi.fn() });
  try {
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label^="Change priority"]')!;
    expect(trigger).toBeTruthy();
    expect(trigger.classList.contains("min-h-(--sz-44px)")).toBe(true);
    expect(trigger.classList.contains("min-w-(--sz-44px)")).toBe(true);
    expect(trigger.classList.contains("focus-visible:ring-ring")).toBe(true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});