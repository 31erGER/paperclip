// @vitest-environment jsdom
// SOF-219 (SOF-214 Step 3): the row workspace column is the only filter
// control for workspaces, so a saved workspace selection must survive
// reload and clicking the same workspace again must clear it.
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExecutionWorkspaceSummary, Issue } from "@paperclipai/shared";
import { queryKeys } from "@/lib/queryKeys";
import { taskCollectionPreferencesStorageKey } from "@/lib/task-collection-preferences";
import {
  getInitialWorkspaceViewState,
  IssuesList,
  nextWorkspaceFilterSelection,
  normalizeIssueViewState,
} from "./IssuesList";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const issuesApiMock = vi.hoisted(() => ({
  listCompact: vi.fn(async () => [] as Issue[]),
  listLabels: vi.fn(async () => []),
}));
const executionWorkspacesApiMock = vi.hoisted(() => ({
  listSummaries: vi.fn(async () => [] as ExecutionWorkspaceSummary[]),
  listSummariesByIds: vi.fn(async () => [] as ExecutionWorkspaceSummary[]),
}));

vi.mock("@/api/issues", () => ({ issuesApi: issuesApiMock }));
vi.mock("@/api/execution-workspaces", () => ({ executionWorkspacesApi: executionWorkspacesApiMock }));
vi.mock("@/context/CompanyContext", () => ({ useCompany: () => ({ selectedCompanyId: "company-1" }) }));
vi.mock("@/context/DialogContext", () => ({ useDialogActions: () => ({ openNewIssue: () => {} }) }));
vi.mock("@/hooks/useStreamlinedUiEnabled", () => ({ useStreamlinedUiEnabled: () => ({ enabled: true }) }));
vi.mock("@/hooks/useShowAgentCreatedTasks", () => ({ useShowAgentCreatedTasks: () => false }));
vi.mock("@/hooks/useWarmTaskDetailCode", () => ({ useWarmTaskDetailCode: () => {} }));
vi.mock("@/hooks/useIssueRowDetails", () => ({ useIssueRowDetails: () => ({ enrichIssueRow: (issue: Issue) => issue }) }));
vi.mock("@/lib/router", () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("./IssueRow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./IssueRow")>()),
  IssueRow: ({ issue, desktopTrailing }: { issue: Issue; desktopTrailing?: ReactNode }) => (
    <div data-task-row>
      <span data-task-title>{issue.title}</span>
      {desktopTrailing}
    </div>
  ),
}));
vi.mock("./KanbanBoard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./KanbanBoard")>()),
  KanbanBoard: ({ issues }: { issues: Issue[] }) => (
    <div data-board>{issues.map((issue) => <span key={issue.id} data-task-row>{issue.title}</span>)}</div>
  ),
}));

describe("normalizeIssueViewState workspace restore", () => {
  it("keeps a saved workspace selection instead of dropping it", () => {
    expect(normalizeIssueViewState({ workspaces: ["ws-alpha"] }).workspaces).toEqual(["ws-alpha"]);
  });

  it("drops invalid workspace entries but keeps the valid ones", () => {
    expect(normalizeIssueViewState({ workspaces: ["ws-alpha", 42, null] }).workspaces).toEqual(["ws-alpha"]);
    expect(normalizeIssueViewState({ workspaces: "ws-alpha" }).workspaces).toEqual([]);
    expect(normalizeIssueViewState({}).workspaces).toEqual([]);
  });
});

describe("getInitialWorkspaceViewState URL override", () => {
  const stored = {
    viewState: normalizeIssueViewState({ workspaces: ["saved-ws"] }),
    source: "current" as const,
  };

  it("lets URL initialWorkspaces override the saved selection", () => {
    expect(getInitialWorkspaceViewState(stored, undefined, ["url-ws"]).workspaces).toEqual(["url-ws"]);
  });

  it("keeps the saved selection when the URL has no workspaces", () => {
    expect(getInitialWorkspaceViewState(stored, undefined, undefined).workspaces).toEqual(["saved-ws"]);
  });
});

describe("nextWorkspaceFilterSelection row toggle", () => {
  it("selects the clicked workspace when nothing is selected", () => {
    expect(nextWorkspaceFilterSelection([], "ws-alpha")).toEqual(["ws-alpha"]);
  });

  it("clears the selection when the same workspace is clicked again", () => {
    expect(nextWorkspaceFilterSelection(["ws-alpha"], "ws-alpha")).toEqual([]);
  });

  it("replaces a different single selection", () => {
    expect(nextWorkspaceFilterSelection(["ws-beta"], "ws-alpha")).toEqual(["ws-alpha"]);
  });

  it("collapses a multi-selection to the clicked workspace", () => {
    expect(nextWorkspaceFilterSelection(["ws-alpha", "ws-beta"], "ws-alpha")).toEqual(["ws-alpha"]);
  });
});

describe("IssuesList workspace filter restore + toggle-off", () => {
  let client: QueryClient;
  let container: HTMLDivElement;
  let root: Root;
  let createIssue: typeof import("../../storybook/fixtures/paperclipData").createIssue;

  beforeEach(async () => {
    vi.clearAllMocks();
    localStorage.clear();
    ({ createIssue } = await vi.importActual<typeof import("../../storybook/fixtures/paperclipData")>(
      "../../storybook/fixtures/paperclipData",
    ));
    client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(queryKeys.auth.session, { user: { id: "user-1" } });
    client.setQueryData(queryKeys.access.companyUserDirectory("company-1"), { users: [] });
    client.setQueryData(queryKeys.instance.experimentalSettings, {
      enableIsolatedWorkspaces: true,
      enableExternalObjects: false,
    });
    executionWorkspacesApiMock.listSummariesByIds.mockResolvedValue([
      { id: "ws-alpha", name: "Alpha", mode: "isolated_workspace" } as ExecutionWorkspaceSummary,
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    client.clear();
  });

  const renderList = () => act(async () => root.render(
    <QueryClientProvider client={client}>
      <IssuesList
        issues={[
          createIssue({
            id: "task-in-ws", companyId: "company-1", title: "Workspace task",
            executionWorkspaceId: "ws-alpha", projectId: null, projectWorkspaceId: null,
            project: null, currentExecutionWorkspace: null,
            updatedAt: new Date("2026-04-20T11:57:00.000Z"),
          }),
          createIssue({
            id: "task-loose", companyId: "company-1", title: "Loose task",
            executionWorkspaceId: null, projectId: null, projectWorkspaceId: null,
            project: null, currentExecutionWorkspace: null,
            updatedAt: new Date("2026-04-20T11:50:00.000Z"),
          }),
        ]}
        agents={[]}
        projects={[]}
        viewStateKey="paperclip:issues-view"
        onUpdateIssue={() => {}}
      />
    </QueryClientProvider>,
  ));

  const preferencesKey = taskCollectionPreferencesStorageKey({
    companyId: "company-1",
    collectionKey: "paperclip:issues-view",
  });
  const seedPreferences = (viewState: Record<string, unknown>, columns: string[]) =>
    localStorage.setItem(preferencesKey, JSON.stringify({
      version: 1,
      companyId: "company-1",
      collectionKey: "paperclip:issues-view",
      viewState: { viewMode: "list", groupBy: "none", nestingEnabled: false, ...viewState },
      viewStateSource: "stored",
      columns,
    }));

  const visibleTitles = () =>
    [...container.querySelectorAll("[data-task-title]")].map((el) => el.textContent);
  const workspaceButton = () =>
    [...container.querySelectorAll("button")].find((button) => button.textContent === "Alpha");

  it("restores the saved workspace filter on a plain revisit and toggles it off again", async () => {
    seedPreferences({ workspaces: ["ws-alpha"] }, ["status", "id", "updated", "workspace"]);
    await renderList();
    expect(visibleTitles()).toEqual(["Workspace task"]);
    // Wait for the workspace summary query to resolve so the row button exists.
    await vi.waitFor(() => expect(workspaceButton()).toBeTruthy());
    // Clicking the same workspace again clears the restored filter.
    await act(async () => workspaceButton()!.click());
    expect(visibleTitles()).toEqual(["Workspace task", "Loose task"]);
  });

  it("toggles the workspace filter on and off from the row workspace cell and persists it", async () => {
    // The workspace column must be enabled (user preference) for the cell to be clickable.
    seedPreferences({}, ["status", "id", "updated", "workspace"]);
    await renderList();
    expect(visibleTitles()).toEqual(["Workspace task", "Loose task"]);
    // Wait for the workspace summary query to resolve so the row button exists.
    await vi.waitFor(() => expect(workspaceButton()).toBeTruthy());
    await act(async () => workspaceButton()!.click());
    expect(visibleTitles()).toEqual(["Workspace task"]);
    const saved = JSON.parse(localStorage.getItem(preferencesKey) ?? "{}");
    expect(saved.viewState.workspaces).toEqual(["ws-alpha"]);
    await act(async () => workspaceButton()!.click());
    expect(visibleTitles()).toEqual(["Workspace task", "Loose task"]);
  });
});
