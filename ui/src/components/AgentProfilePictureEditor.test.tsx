// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentProfilePictureEditor } from "./AgentProfilePictureEditor";

vi.mock("@/lib/agent-avatar-crop", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/agent-avatar-crop")>();
  return { ...actual, exportCroppedAvatarBase64: vi.fn(() => "mock-base64") };
});

async function renderEditor(onSave: (imageBase64: string, avatarShape: string) => void, initialShape: "square" | "circle" = "square") {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const render = (shape: "square" | "circle") => act(async () => {
    root.render(
      <AgentProfilePictureEditor open imageSrc="blob:test" initialShape={shape} onCancel={() => {}} onSave={onSave} />,
    );
  });
  await render(initialShape);
  return { container, root, rerender: render };
}

function loadImage(naturalWidth: number, naturalHeight: number) {
  const img = document.body.querySelector<HTMLImageElement>("img[src='blob:test']");
  expect(img).toBeTruthy();
  Object.defineProperty(img!, "naturalWidth", { value: naturalWidth, configurable: true });
  Object.defineProperty(img!, "naturalHeight", { value: naturalHeight, configurable: true });
  act(() => { img!.dispatchEvent(new Event("load")); });
  return img!;
}

afterEach(() => { document.body.innerHTML = ""; });

describe("AgentProfilePictureEditor shape", () => {
  it("shows the shape selector and clips the cutout to the chosen form", async () => {
    const { container } = await renderEditor(vi.fn());
    const hexagon = document.body.querySelector<HTMLButtonElement>('button[aria-label="Shape: hexagon"]');
    expect(hexagon).toBeTruthy();
    act(() => { hexagon!.click(); });
    const viewport = document.body.querySelector<HTMLElement>('[role="application"]');
    expect(viewport?.style.clipPath).toContain("polygon(25% 0%");
  });

  it("saves the cropped picture together with the chosen shape", async () => {
    const onSave = vi.fn();
    await renderEditor(onSave);
    loadImage(800, 600);
    const circle = document.body.querySelector<HTMLButtonElement>('button[aria-label="Shape: circle"]');
    act(() => { circle!.click(); });
    const save = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button"))
      .find((entry) => entry.textContent?.includes("Save cropped picture"));
    expect(save?.disabled).toBe(false);
    act(() => { save!.click(); });
    expect(onSave).toHaveBeenCalledWith("mock-base64", "circle");
  });

  it("keeps the loaded picture when the initial shape prop changes", async () => {
    const { rerender } = await renderEditor(vi.fn());
    loadImage(800, 600);
    await rerender("circle");
    const save = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button"))
      .find((entry) => entry.textContent?.includes("Save cropped picture"));
    expect(save?.disabled).toBe(false);
    expect(document.body.querySelector('img[src="blob:test"]')?.className).not.toContain("hidden");
  });

  it("does not reset the crop when the load event fires again for the same image", async () => {
    const onSave = vi.fn();
    await renderEditor(onSave);
    const img = loadImage(800, 600);
    act(() => { img.dispatchEvent(new Event("load")); });
    const save = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button"))
      .find((entry) => entry.textContent?.includes("Save cropped picture"));
    expect(save?.disabled).toBe(false);
  });
});