// @vitest-environment jsdom
// fork 31erGER
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Agent, Company, Issue } from "@paperclipai/shared";
import type { LiveRunForIssue } from "@/api/heartbeats";

vi.mock("@/lib/router", async () => {
  const rr = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...rr };
});

const mocks = vi.hoisted(() => ({
  liveRunsForCompany: vi.fn(),
  agentsList: vi.fn(),
  chatsList: vi.fn(),
  issuesGet: vi.fn(),
  updateIssue: vi.fn(),
  getGeneral: vi.fn(),
  pushToast: vi.fn(),
}));

vi.mock("@/api/heartbeats", () => ({
  heartbeatsApi: { liveRunsForCompany: mocks.liveRunsForCompany },
}));
vi.mock("@/api/agents", () => ({
  agentsApi: { list: mocks.agentsList },
}));
vi.mock("@/api/agentChats", () => ({
  agentChatsApi: { list: mocks.chatsList },
}));
vi.mock("@/api/issues", () => ({
  issuesApi: { get: mocks.issuesGet, update: mocks.updateIssue },
}));
vi.mock("@/api/instanceSettings", () => ({
  instanceSettingsApi: { getGeneral: mocks.getGeneral },
}));
vi.mock("@/context/ToastContext", () => ({
  useToastActions: () => ({ pushToast: mocks.pushToast }),
}));
vi.mock("@/hooks/useDeploymentProfile", () => ({
  useDeploymentProfile: () => ({
    profile: "local_only",
    isLocal: true,
    showCostMetrics: false,
    loaded: true,
  }),
}));

const companyAlpha = {
  id: "comp-alpha",
  name: "Alpha Labs",
  issuePrefix: "ALP",
  status: "active",
} as Company;

const companyBeta = {
  id: "comp-beta",
  name: "Beta Studio",
  issuePrefix: "BET",
  status: "active",
} as Company;

vi.mock("@/context/CompanyContext", () => ({
  useCompany: () => ({
    companies: [companyAlpha, companyBeta],
    selectedCompanyId: companyAlpha.id,
    selectedCompany: companyAlpha,
  }),
}));

import { SidebarQueuePeek } from "./SidebarQueuePeek";

const engAgent = {
  id: "agent-eng",
  companyId: companyAlpha.id,
  name: "Engineer",
  urlKey: "engineer",
  role: "engineer",
  reportsTo: "agent-ceo",
  status: "running",
} as Agent;

const betaAgent = {
  id: "agent-beta",
  companyId: companyBeta.id,
  name: "Researcher",
  urlKey: "researcher",
  role: "researcher",
  reportsTo: "agent-beta-lead",
  status: "idle",
} as Agent;

function makeRun(overrides: Partial<LiveRunForIssue>): LiveRunForIssue {
  return {
    id: "run-1",
    status: "running",
    invocationSource: "assignment",
    triggerDetail: null,
    startedAt: "2026-01-01T00:00:00Z",
    finishedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    agentId: engAgent.id,
    agentName: engAgent.name,
    adapterType: "pi_local",
    issueId: "issue-1",
    ...overrides,
  };
}

function makeIssue(overrides: Partial<Issue>): Issue {
  return {
    id: "issue-1",
    companyId: companyAlpha.id,
    identifier: "ALP-1",
    title: "Task one",
    parallelizable: false,
    ...overrides,
  } as Issue;
}

let root: Root;
let container: HTMLDivElement;

async function flushUntil(predicate: () => boolean, attempts = 20): Promise<void> {
  for (let i = 0; i < attempts; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    if (predicate()) return;
  }
  throw new Error("flushUntil: predicate never became true");
}

async function renderPeek(): Promise<void> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SidebarQueuePeek />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.liveRunsForCompany.mockReset();
  mocks.agentsList.mockReset();
  mocks.chatsList.mockReset();
  mocks.issuesGet.mockReset();
  mocks.updateIssue.mockReset();
  mocks.getGeneral.mockReset();
  mocks.pushToast.mockReset();
  mocks.getGeneral.mockResolvedValue({ maxConcurrentAgentRuns: 4 });
  mocks.chatsList.mockResolvedValue([]);
  mocks.agentsList.mockImplementation(async (companyId: string) =>
    companyId === companyBeta.id ? [betaAgent] : [engAgent],
  );
  mocks.updateIssue.mockResolvedValue({});
});

afterEach(async () => {
  if (root) {
    await act(async () => root.unmount());
  }
  container?.remove();
  vi.unstubAllGlobals();
});

describe("SidebarQueuePeek", () => {
  it("renders one permanent + parallel slots from the effective limit, globally across companies", async () => {
    mocks.liveRunsForCompany.mockImplementation(async (companyId: string) => {
      if (companyId === companyAlpha.id) {
        return [
          makeRun({
            id: "run-alpha-1",
            status: "running",
            startedAt: "2026-01-01T00:00:00Z",
            issueId: "issue-alpha-1",
          }),
          makeRun({
            id: "run-alpha-2",
            status: "queued",
            startedAt: null,
            createdAt: "2026-01-01T02:00:00Z",
            issueId: "issue-alpha-2",
          }),
        ];
      }
      return [
        makeRun({
          id: "run-beta-1",
          status: "queued",
          startedAt: null,
          createdAt: "2026-01-01T01:00:00Z",
          agentId: betaAgent.id,
          agentName: betaAgent.name,
          issueId: "issue-beta-1",
        }),
      ];
    });
    mocks.issuesGet.mockImplementation(async (issueId: string) => {
      if (issueId === "issue-alpha-1") {
        return makeIssue({ id: issueId, identifier: "ALP-1", title: "Alpha running task" });
      }
      if (issueId === "issue-alpha-2") {
        return makeIssue({ id: issueId, identifier: "ALP-2", title: "Alpha queued task", parallelizable: false });
      }
      return makeIssue({
        id: issueId,
        companyId: companyBeta.id,
        identifier: "BET-1",
        title: "Beta queued task",
        parallelizable: true,
      });
    });

    await renderPeek();
    await flushUntil(
      () =>
        container
          .querySelector('[data-testid="queue-peek-item-run-alpha-2"]')
          ?.textContent?.includes("ALP-2") ?? false,
    );

    // 4 slots: 1 occupied (base) + 3 available parallel slots.
    const slots = container.querySelectorAll('[data-testid^="queue-peek-slot-"]');
    expect(slots).toHaveLength(4);
    expect(container.querySelector('[data-testid="queue-peek-slot-base-1"]')?.getAttribute("data-slot-state")).toBe("occupied");
    expect(container.querySelector('[data-testid="queue-peek-slot-base-1"]')?.textContent).toContain("Engineer");
    expect(container.querySelector('[data-testid="queue-peek-slot-parallel-2"]')?.getAttribute("data-slot-state")).toBe("available");

    // Queued list is global: both companies appear.
    expect(container.querySelector('[data-testid="queue-peek-item-run-alpha-2"]')?.textContent).toContain("ALP-2");
    expect(container.querySelector('[data-testid="queue-peek-item-run-beta-1"]')?.textContent).toContain("BET-1");
    // Buttons live on their own line below the text, with compact labels that fit the sidebar width.
    expect(container.querySelector('[data-testid="queue-peek-item-actions-run-alpha-2"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="queue-peek-parallelizable-run-alpha-2"]')?.textContent).toBe("Parallelize");
    expect(container.querySelector('[data-testid="queue-peek-parallelizable-run-beta-1"]')?.textContent).toBe("Parallelizable ✓");
    // Jump href goes to the task page (prefix + /issues/<id>).
    expect(container.querySelector('[data-testid="queue-peek-jump-run-alpha-2"]')?.getAttribute("href")).toBe("/ALP/issues/issue-alpha-2");
    expect(container.querySelector('[data-testid="queue-peek-jump-run-beta-1"]')?.getAttribute("href")).toBe("/BET/issues/issue-beta-1");

    // Toggling parallelizable flips the flag via issuesApi.update.
    await act(async () => {
      container.querySelector('[data-testid="queue-peek-parallelizable-run-alpha-2"]')?.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    expect(mocks.updateIssue).toHaveBeenCalledWith("issue-alpha-2", { parallelizable: true });

    await act(async () => {
      container.querySelector('[data-testid="queue-peek-parallelizable-run-beta-1"]')?.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    expect(mocks.updateIssue).toHaveBeenCalledWith("issue-beta-1", { parallelizable: false });
  });

  it("caps the queued list at 5 rows and links the overflow to /queue", async () => {
    const queuedRuns = Array.from({ length: 7 }, (_, i) =>
      makeRun({
        id: `run-q-${i + 1}`,
        status: "queued",
        startedAt: null,
        createdAt: `2026-01-01T0${i}:00:00Z`,
        issueId: `issue-q-${i + 1}`,
      }),
    );
    mocks.liveRunsForCompany.mockImplementation(async (companyId: string) =>
      companyId === companyAlpha.id ? queuedRuns : [],
    );
    mocks.issuesGet.mockImplementation(async (issueId: string) =>
      makeIssue({ id: issueId, identifier: `ALP-${issueId.slice(-1)}`, title: `Queued ${issueId}` }),
    );

    await renderPeek();
    await flushUntil(() => Boolean(container.querySelector('[data-testid="queue-peek-more"]')));

    expect(container.querySelectorAll('[data-testid^="queue-peek-item-run-"]')).toHaveLength(5);
    expect(container.querySelector('[data-testid="queue-peek-more"]')?.textContent).toContain("+2 more");
    expect(container.querySelector('[data-testid="queue-peek-more"]')?.getAttribute("href")).toBe("/queue");
  });

  it("shows filled slots as chips only (no Active now list), globally, including heartbeat runs without a task", async () => {
    mocks.liveRunsForCompany.mockImplementation(async (companyId: string) => {
      if (companyId === companyAlpha.id) {
        return [
          makeRun({
            id: "run-alpha-1",
            status: "running",
            startedAt: "2026-01-01T00:00:00Z",
            issueId: "issue-alpha-1",
          }),
        ];
      }
      return [
        makeRun({
          id: "run-beta-heartbeat",
          status: "running",
          startedAt: "2026-01-01T00:10:00Z",
          agentId: betaAgent.id,
          agentName: betaAgent.name,
          issueId: null,
          invocationSource: "timer",
        }),
        makeRun({
          id: "run-beta-2",
          status: "running",
          startedAt: "2026-01-01T00:20:00Z",
          agentId: betaAgent.id,
          agentName: betaAgent.name,
          issueId: "issue-beta-2",
        }),
      ];
    });
    mocks.issuesGet.mockImplementation(async (issueId: string) =>
      issueId === "issue-alpha-1"
        ? makeIssue({ id: issueId, identifier: "ALP-1", title: "Alpha running task" })
        : makeIssue({
            id: issueId,
            companyId: companyBeta.id,
            identifier: "BET-2",
            title: "Beta running task",
          }),
    );

    await renderPeek();
    await flushUntil(
      () =>
        container.querySelectorAll('[data-testid^="queue-peek-slot-"][data-slot-state="occupied"]').length >= 3,
    );

    // Filled slots are the slot chips themselves: 3 occupied + 1 available (limit 4),
    // across both companies, with jump links. No separate Active now list.
    expect(container.querySelectorAll('[data-testid^="queue-peek-active-"]')).toHaveLength(0);
    expect(container.querySelector('[data-testid="queue-peek-slot-base-1"]')?.textContent).toContain("Engineer");
    expect(container.querySelector('[data-testid="queue-peek-slot-base-1"]')?.textContent).toContain("ALP");
    expect(container.querySelector('[data-testid="queue-peek-slot-base-1"]')?.getAttribute("href")).toBe("/ALP/issues/issue-alpha-1");
    // Heartbeat run without a task occupies a parallel slot with a run-detail jump.
    expect(container.querySelector('[data-testid="queue-peek-slot-parallel-2"]')?.textContent).toContain("Researcher");
    expect(container.querySelector('[data-testid="queue-peek-slot-parallel-2"]')?.getAttribute("href")).toContain("/runs/run-beta-heartbeat");
    expect(container.querySelector('[data-testid="queue-peek-slot-parallel-3"]')?.textContent).toContain("BET");
    expect(container.querySelectorAll('[data-testid^="queue-peek-slot-"][data-slot-state="occupied"]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-testid^="queue-peek-slot-"][data-slot-state="available"]')).toHaveLength(1);
    // Queued section is always visible, with an explicit empty state.
    expect(container.querySelector('[data-testid="queue-peek-queued-empty"]')?.textContent).toContain("No queued tasks");
  });

  it("shows all slots available and the queued empty state when nothing is running or queued", async () => {
    mocks.liveRunsForCompany.mockResolvedValue([]);

    await renderPeek();
    await flushUntil(() => Boolean(container.querySelector('[data-testid="queue-peek-queued-empty"]')));

    expect(container.querySelectorAll('[data-testid^="queue-peek-slot-"][data-slot-state="available"]')).toHaveLength(4);
    expect(container.querySelector('[data-testid="queue-peek-queued-empty"]')?.textContent).toContain("No queued tasks");
  });
});