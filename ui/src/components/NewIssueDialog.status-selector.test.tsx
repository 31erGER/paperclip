// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewIssueDialog } from "./NewIssueDialog";

// Radix Popover relies on PointerEvent, pointer capture, matchMedia and
// ResizeObserver, none of which jsdom implements. Stub them so the selector
// popover can open in tests (same approach as JsonSchemaForm.test.tsx).
if (!globalThis.PointerEvent) {
  (globalThis as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = MouseEvent;
}
if (typeof Element !== "undefined" && !Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
}
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
  (globalThis as unknown as { ResizeObserver?: typeof ResizeObserverStub }).ResizeObserver ?? ResizeObserverStub;
if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

const state = vi.hoisted(() => ({
  newIssueOpen: true,
  newIssueDefaults: {} as Record<string, unknown>,
  listIssues: vi.fn(),
  listCompactIssues: vi.fn(),
  create: vi.fn(),
}));

vi.mock("../lib/router", async () => {
  const router = await import("react-router-dom");
  return {
    useNavigate: router.useNavigate,
  };
});

vi.mock("../context/DialogContext", () => ({
  useDialog: () => ({
    newIssueOpen: state.newIssueOpen,
    newIssueDefaults: state.newIssueDefaults,
    closeNewIssue: vi.fn(),
  }),
}));

vi.mock("../context/CompanyContext", () => ({
  useCompany: () => ({
    companies: [{ id: "company-1", name: "Ops", status: "active" }],
    selectedCompanyId: "company-1",
    selectedCompany: { id: "company-1", name: "Ops", status: "active" },
  }),
}));

vi.mock("../context/SidebarContext", () => ({
  useSidebar: () => ({ isMobile: false }),
}));

vi.mock("../context/ToastContext", () => ({
  useToastActions: () => ({ pushToast: vi.fn() }),
}));

vi.mock("../api/issues", () => ({
  issuesApi: {
    list: state.listIssues,
    listCompact: state.listCompactIssues,
    get: vi.fn(),
    create: state.create,
    upsertDocument: vi.fn(),
    uploadAttachment: vi.fn(),
  },
}));

vi.mock("../api/agents", () => ({
  agentsApi: { list: vi.fn().mockResolvedValue([]) },
}));

vi.mock("../api/projects", () => ({
  projectsApi: { list: vi.fn().mockResolvedValue([]) },
}));

vi.mock("../api/access", () => ({
  accessApi: { listUserDirectory: vi.fn().mockResolvedValue({ users: [] }) },
}));

vi.mock("../api/auth", () => ({
  authApi: { getSession: vi.fn().mockResolvedValue({ user: { id: "user-1" } }) },
}));

vi.mock("../api/instanceSettings", () => ({
  instanceSettingsApi: { getExperimental: vi.fn().mockResolvedValue({ enableIsolatedWorkspaces: false }) },
}));

vi.mock("../api/execution-workspaces", () => ({
  executionWorkspacesApi: { listSummaries: vi.fn().mockResolvedValue([]) },
}));

vi.mock("./primary-agent/PrimaryAgentPresentation", () => ({
  usePrimaryAgentPresentation: () => null,
}));

vi.mock("@/hooks/useWorkspaceIsolationControls", () => ({
  useWorkspaceIsolationControls: () => ({ visible: false, loaded: true }),
}));

vi.mock("../hooks/useStreamlinedUiEnabled", () => ({
  useStreamlinedUiEnabled: () => ({ enabled: false }),
}));

vi.mock("../hooks/useCoordinatorWorkspaceEnabled", () => ({
  useCoordinatorWorkspaceEnabled: () => ({ enabled: false }),
}));

vi.mock("../hooks/useProjectOrder", () => ({
  useProjectOrder: ({ projects }: { projects: unknown[] }) => ({ orderedProjects: projects }),
}));

vi.mock("../hooks/useDraftOwner", () => ({
  useDraftOwner: () => "user-1",
  useDraftOwnerReader: () => () => "user-1",
}));

vi.mock("../hooks/useStagedIssueFiles", () => ({
  useStagedIssueFiles: () => ({
    files: [],
    setFiles: vi.fn(),
    restoring: false,
    error: null,
    addFiles: vi.fn(),
    removeFile: vi.fn(),
    clearFiles: vi.fn(),
    replaceFiles: vi.fn(),
  }),
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
}));

// Render the real contextBar (where the status selector lives) plus a submit
// button wired to the real creation.onSubmit handler. The durable submit
// queue is intentionally NOT mocked, so submission flows through
// issuesApi.create exactly as in production.
vi.mock("./task-chat/TaskChatComposer", () => ({
  // Render creation.details too: that is where NewIssueDialog renders the
  // assigned-backlog warning note. Expose onPendingAssigneeChange through a
  // test button so tests exercise the real handler in NewIssueDialog.
  TaskChatComposer: ({ creation, onPendingAssigneeChange }: { creation?: {
    contextBar?: React.ReactNode;
    details?: React.ReactNode;
    onSubmit?: (body: string, mode: string, settings: null) => Promise<void>;
  }; onPendingAssigneeChange?: (value: string | null) => void }) => (
    <div>
      {creation?.contextBar}
      {creation?.details}
      <button
        type="button"
        data-testid="test-set-assignee"
        onClick={() => onPendingAssigneeChange?.("agent:agent-1")}
      >
        Set assignee
      </button>
      <button
        type="button"
        data-testid="test-submit"
        onClick={() => void creation?.onSubmit?.("Status selector task", "standard", null)}
      >
        Create task
      </button>
    </div>
  ),
}));

vi.mock("./task-chat/presentation-mode", () => ({
  TaskChatPresentationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("../pages/secrets/MissingUserSecretsBanner", () => ({
  MissingUserSecretsBanner: () => null,
}));

describe("NewIssueDialog status selector", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    state.newIssueOpen = true;
    state.newIssueDefaults = {};
    state.listIssues.mockReset();
    state.listCompactIssues.mockReset();
    state.create.mockReset();
    state.create.mockResolvedValue({ id: "issue-1", identifier: "OPS-1", title: "Status selector task" });
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch {}
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    queryClient.clear();
  });

  async function renderDialog() {
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <NewIssueDialog />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
  }

  function statusTrigger(): HTMLElement {
    const trigger = container.querySelector<HTMLElement>('[data-testid="new-issue-status-selector"]');
    if (!trigger) throw new Error('Status selector trigger [data-testid="new-issue-status-selector"] not found');
    return trigger;
  }

  function optionButton(label: string): HTMLButtonElement | undefined {
    return [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === label,
    );
  }

  async function chooseStatus(label: string) {
    // InlineEntitySelector opens on focus (openOnFocus); the popover options
    // render into a portal on document.body.
    await act(async () => {
      statusTrigger().focus();
    });
    await vi.waitFor(() => {
      expect(optionButton(label)).toBeTruthy();
    });
    await act(async () => {
      optionButton(label)?.click();
    });
  }

  async function setAssignee() {
    const button = container.querySelector<HTMLButtonElement>('[data-testid="test-set-assignee"]');
    if (!button) throw new Error("test-set-assignee button not found");
    await act(async () => {
      button.click();
    });
  }

  async function submit() {
    const button = container.querySelector<HTMLButtonElement>('[data-testid="test-submit"]');
    if (!button) throw new Error("test-submit button not found");
    await act(async () => {
      button.click();
    });
  }

  it("renders the status selector defaulting to Todo", async () => {
    await renderDialog();

    await vi.waitFor(() => {
      expect(statusTrigger().textContent).toContain("Todo");
    });
    expect(statusTrigger().textContent).not.toContain("Backlog");
  });

  it("shows a placeholder when the initial status is neither Todo nor Backlog", async () => {
    state.newIssueDefaults = { status: "in_progress" };
    await renderDialog();

    await vi.waitFor(() => {
      expect(statusTrigger().textContent).toContain("Status");
    });
    expect(statusTrigger().textContent).not.toContain("Todo");
    expect(statusTrigger().textContent).not.toContain("Backlog");
  });

  it("submits status backlog when Backlog is chosen", async () => {
    await renderDialog();

    await chooseStatus("Backlog");
    await vi.waitFor(() => {
      expect(statusTrigger().textContent).toContain("Backlog");
    });

    await submit();

    await vi.waitFor(() => {
      expect(state.create).toHaveBeenCalled();
    });
    expect(state.create).toHaveBeenCalledWith(
      "company-1",
      expect.objectContaining({ status: "backlog" }),
    );
  });

  it("keeps Backlog when an assignee is chosen after Backlog, and shows the assigned-backlog warning", async () => {
    await renderDialog();

    await chooseStatus("Backlog");
    await vi.waitFor(() => {
      expect(statusTrigger().textContent).toContain("Backlog");
    });

    await setAssignee();

    await vi.waitFor(() => {
      expect(container.querySelector('[data-testid="new-issue-assigned-backlog-note"]')).toBeTruthy();
      expect(statusTrigger().textContent).toContain("Backlog");
    });
    expect(container.querySelector('[data-testid="new-issue-assigned-backlog-note"]')?.textContent).toContain(
      "Backlog",
    );

    await submit();

    await vi.waitFor(() => {
      expect(state.create).toHaveBeenCalled();
    });
    expect(state.create).toHaveBeenCalledWith(
      "company-1",
      expect.objectContaining({ status: "backlog", assigneeAgentId: "agent-1" }),
    );
  });

  it("submits status todo by default", async () => {
    await renderDialog();

    await submit();

    await vi.waitFor(() => {
      expect(state.create).toHaveBeenCalled();
    });
    expect(state.create).toHaveBeenCalledWith(
      "company-1",
      expect.objectContaining({ status: "todo" }),
    );
  });
});