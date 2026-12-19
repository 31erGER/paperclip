// @vitest-environment jsdom
// fork 31erGER + upstream NewProjectDialog tests
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@paperclipai/shared";

const mocks = vi.hoisted(() => ({
  createProject: vi.fn(),
  environmentOptions: vi.fn(),
  gitAuthorizationOptions: vi.fn(),
  isLocal: true,
}));

vi.mock("@/api/projects", () => ({
  projectsApi: {
    create: mocks.createProject,
    environmentOptions: mocks.environmentOptions,
    gitAuthorizationOptions: mocks.gitAuthorizationOptions,
  },
}));

vi.mock("@/hooks/useDeploymentProfile", () => ({
  useDeploymentProfile: () => ({
    profile: mocks.isLocal ? "local_only" : "standard",
    isLocal: mocks.isLocal,
    showCostMetrics: !mocks.isLocal,
    loaded: true,
  }),
}));

vi.mock("./ProjectRepositoryInput", () => ({
  repositoryOptionsKey: (companyId: string) => ["repositories", companyId],
  ProjectRepositoryInput: ({ onChange }: { onChange: (repos: unknown[]) => void }) => (
    <div data-testid="project-repo-input">
      <button type="button" onClick={() => onChange([{ id: "1", fullName: "team/private", url: "https://github.com/team/private", private: true, connections: [] }])}>Choose private repo</button>
      <button type="button" onClick={() => onChange([{ id: "2", fullName: "team/public", url: "https://github.com/team/public", private: false, connections: [] }])}>Choose public repo</button>
    </div>
  ),
}));

vi.mock("@/features/connections/ConnectionSetupFlow", () => ({
  ConnectionSetupFlow: () => null,
}));

vi.mock("../lib/recent-projects", () => ({
  trackRecentProject: vi.fn(),
}));

import { NewProjectForm } from "./NewProjectDialog";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
  mocks.isLocal = true;
  mocks.environmentOptions.mockResolvedValue({
    defaultEnvironmentId: "env-local",
    groups: [
      {
        storageProviderPluginId: null,
        environments: [{ id: "env-local", name: "Local" }],
      },
    ],
    error: null,
  });
  mocks.createProject.mockResolvedValue({
    id: "proj-1",
    companyId: "comp-1",
    name: "Demo Project",
  } as Project);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function setNativeInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("NewProjectForm (local folder)", () => {
  it("omits repositoryIds when creating a project with a local project folder", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <NewProjectForm companyId="comp-1" onClose={onClose} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const nameInput = document.body.querySelector<HTMLInputElement>('input[aria-label="Project name"]');
    const folderInput = document.body.querySelector<HTMLInputElement>('input[aria-label="Project folder"]');
    const form = document.body.querySelector("form");
    expect(nameInput).not.toBeNull();
    expect(folderInput).not.toBeNull();
    expect(form).not.toBeNull();

    // In local mode, GitHub repository picker should not be shown alongside required local folder.
    expect(document.body.querySelector('[data-testid="project-repo-input"]')).toBeNull();

    await act(async () => {
      setNativeInputValue(nameInput!, "Demo Project");
      setNativeInputValue(folderInput!, "/tmp/demo-project");
    });

    await act(async () => {
      form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(mocks.createProject).toHaveBeenCalledTimes(1);
    const [companyId, payload] = mocks.createProject.mock.calls[0]!;
    expect(companyId).toBe("comp-1");
    expect(payload.workspace).toEqual({
      name: "Project folder",
      sourceType: "local_path",
      cwd: "/tmp/demo-project",
      isPrimary: true,
    });
    expect("repositoryIds" in payload).toBe(false);
  });
});

describe("NewProjectForm (git authorization)", () => {
  it.each([true, false])("asks for private repository access only when the provider requires it: %s", async (requiresGitAuthorization) => {
    mocks.isLocal = false;
    mocks.environmentOptions.mockResolvedValue({
      groups: [{ storageProviderPluginId: "storage", requiresGitAuthorization, environments: [{ id: "environment", name: "Managed" }] }],
      defaultEnvironmentId: "environment",
      error: null,
    });
    mocks.gitAuthorizationOptions.mockResolvedValue([
      { grantId: "grant", login: "octo", connectionName: "GitHub", repositoryIds: ["1"] },
    ]);
    mocks.createProject.mockResolvedValue({ id: "project" } as Project);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const close = vi.fn();
    try {
      await act(async () => root.render(<QueryClientProvider client={client}><NewProjectForm companyId="company" onClose={close} /></QueryClientProvider>));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      const name = document.querySelector<HTMLInputElement>('input[aria-label="Project name"]')!;
      await act(async () => { setNativeInputValue(name, "Source project"); });
      const button = (text: string) => [...document.querySelectorAll("button")].find((btn) => btn.textContent === text)!;
      await act(async () => button("Choose private repo").click());
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
      if (requiresGitAuthorization) {
        expect(button("Create project").disabled).toBe(true);
        expect(document.body.textContent).toContain("until you revoke access");
        await vi.waitFor(async () => {
          await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
          expect(document.querySelector('option[value="grant"]')).not.toBeNull();
        });
        const select = document.querySelector<HTMLSelectElement>('select[aria-label="GitHub account for project"]')!;
        await act(async () => { select.value = "grant"; select.dispatchEvent(new Event("change", { bubbles: true })); });
      } else {
        expect(mocks.gitAuthorizationOptions).not.toHaveBeenCalled();
        expect(document.querySelector('select[aria-label="GitHub account for project"]')).toBeNull();
      }
      expect(button("Create project").disabled).toBe(false);
      await act(async () => button("Create project").click());
      expect(mocks.createProject).toHaveBeenCalledWith("company", expect.objectContaining({
        name: "Source project",
        repositoryIds: ["1"],
        ...(requiresGitAuthorization ? { gitAuthorizationGrantId: "grant" } : {}),
      }));
      if (!requiresGitAuthorization) {
        expect(mocks.createProject.mock.calls[0]?.[1]).not.toHaveProperty("gitAuthorizationGrantId");
      }
      expect(close).toHaveBeenCalledOnce();
    } finally {
      client.clear();
    }
  });
});
