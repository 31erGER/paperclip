// @vitest-environment jsdom
import { StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { appearanceForPalette } from "@paperclipai/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentsApi } from "@/api/agents";
import { AgentProfilePictureCard } from "./AgentProfilePictureCard";

vi.mock("@/api/agents", () => ({
  agentsApi: {
    setAvatar: vi.fn(),
    update: vi.fn(),
    listProfilePictures: vi.fn(),
    profilePictureContentUrl: vi.fn((companyId: string, name: string) => `/api/companies/${companyId}/agent-profile-pictures/${name}/content`),
  },
}));

vi.mock("@/lib/agent-avatar-crop", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/agent-avatar-crop")>();
  return { ...actual, exportCroppedAvatarBase64: vi.fn(() => "mock-base64") };
});

const agent = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Dot",
  status: "active",
  appearance: { ...appearanceForPalette("deep-tide"), customAvatarAssetId: "33333333-3333-4333-8333-333333333333" },
};

async function renderCard() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <AgentProfilePictureCard agent={agent} companyId="company-1" />
      </QueryClientProvider>,
    );
  });
  return { container, root };
}

async function waitForText(container: HTMLElement, text: string) {
  for (let i = 0; i < 50; i++) {
    if (container.textContent?.includes(text)) return;
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  }
  throw new Error(`Timed out waiting for "${text}"`);
}

function clickButton(container: HTMLElement, label: string) {
  const button = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
    .find((entry) => entry.textContent?.includes(label));
  expect(button, `button "${label}"`).toBeTruthy();
  act(() => { button!.click(); });
}

beforeEach(() => {
  vi.mocked(agentsApi.setAvatar).mockResolvedValue({} as never);
  vi.mocked(agentsApi.update).mockResolvedValue({} as never);
  vi.mocked(agentsApi.listProfilePictures).mockResolvedValue({ configured: false, dirExists: false, files: [] });
});
afterEach(() => { document.body.innerHTML = ""; vi.clearAllMocks(); });

describe("AgentProfilePictureCard", () => {
  it("shows the current picture state and upload actions", async () => {
    const { container } = await renderCard();
    expect(container.textContent).toContain("Profile picture");
    expect(container.textContent).toContain("A custom picture is set");
    expect(container.textContent).toContain("Upload photo");
    expect(container.textContent).toContain("Choose from folder");
    expect(container.textContent).toContain("Remove");
  });

  it("removes the custom picture via setAvatar(null)", async () => {
    const { container } = await renderCard();
    clickButton(container, "Remove");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(agentsApi.setAvatar).toHaveBeenCalledWith("company-1", agent.id, null);
  });

  it("explains the missing folder configuration when the folder is unconfigured", async () => {
    const { container } = await renderCard();
    clickButton(container, "Choose from folder");
    await waitForText(container, "No picture folder is configured yet");
    expect(container.querySelector('a[href="/company/settings"]')).toBeTruthy();
  });

  it("keeps the uploaded object URL alive while the editor is open (StrictMode double-effect)", async () => {
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:upload-1");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <StrictMode>
          <QueryClientProvider client={queryClient}>
            <AgentProfilePictureCard agent={agent} companyId="company-1" />
          </QueryClientProvider>
        </StrictMode>,
      );
    });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "face.png", { type: "image/png" })], configurable: true });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(createObjectURL).toHaveBeenCalled();
    expect(revokeObjectURL).not.toHaveBeenCalledWith("blob:upload-1");
    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
  });

  it("saves the picture, then persists the shape on the upload response appearance", async () => {
    vi.mocked(agentsApi.listProfilePictures).mockResolvedValue({
      configured: true, dirExists: true,
      files: [{ name: "face.png", sizeBytes: 10, modifiedAt: "2026-01-01T00:00:00.000Z" }],
    });
    vi.mocked(agentsApi.setAvatar).mockResolvedValue({
      agentId: agent.id,
      appearance: { ...agent.appearance, customAvatarAssetId: "44444444-4444-4444-8444-444444444444" },
      avatarUrl: "/api/assets/new/content",
    } as never);
    const { container } = await renderCard();
    clickButton(container, "Choose from folder");
    await waitForText(container, "face.png");
    const pick = container.querySelector<HTMLButtonElement>('button[aria-label="Use face.png"]');
    act(() => { pick!.click(); });
    // The folder grid renders the same content URL as a thumbnail; the
    // editor's image is the last one in the document.
    const imgs = document.body.querySelectorAll<HTMLImageElement>('img[src="/api/companies/company-1/agent-profile-pictures/face.png/content"]');
    const img = imgs[imgs.length - 1];
    expect(img).toBeTruthy();
    Object.defineProperty(img!, "naturalWidth", { value: 800, configurable: true });
    Object.defineProperty(img!, "naturalHeight", { value: 600, configurable: true });
    act(() => { img!.dispatchEvent(new Event("load")); });
    const circle = document.body.querySelector<HTMLButtonElement>('button[aria-label="Shape: circle"]');
    act(() => { circle!.click(); });
    const save = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button"))
      .find((entry) => entry.textContent?.includes("Save cropped picture"));
    act(() => { save!.click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(agentsApi.setAvatar).toHaveBeenCalledWith("company-1", agent.id, "mock-base64");
    // The shape PATCH must carry the NEW asset from the upload response,
    // not the stale pre-upload appearance (which would wipe the picture).
    expect(agentsApi.update).toHaveBeenCalledWith(agent.id, {
      appearance: expect.objectContaining({ avatarShape: "circle", customAvatarAssetId: "44444444-4444-4444-8444-444444444444" }),
    }, "company-1");
  });

  it("decides the shape in the crop editor, not in the card", async () => {
    const { container } = await renderCard();
    expect(container.querySelector('button[aria-label^="Shape:"]')).toBeNull();
  });

  it("lists folder pictures and opens the crop editor on pick", async () => {
    vi.mocked(agentsApi.listProfilePictures).mockResolvedValue({
      configured: true, dirExists: true,
      files: [{ name: "face.png", sizeBytes: 10, modifiedAt: "2026-01-01T00:00:00.000Z" }],
    });
    const { container } = await renderCard();
    clickButton(container, "Choose from folder");
    await waitForText(container, "face.png");
    const pick = container.querySelector<HTMLButtonElement>('button[aria-label="Use face.png"]');
    expect(pick).toBeTruthy();
    act(() => { pick!.click(); });
    // Radix dialogs render in a portal on document.body, not the card container.
    expect(document.body.textContent).toContain("Crop face.png");
  });
});