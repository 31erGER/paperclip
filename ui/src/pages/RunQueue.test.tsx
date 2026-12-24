// @vitest-environment jsdom
// fork 31erGER
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  Agent,
  Company,
  HeartbeatRun,
  Issue,
  IssueComment,
  IssueQueuedCommentQueue,
  IssueSummary,
} from "@paperclipai/shared";
import type { LiveRunForIssue } from "@/api/heartbeats";
import {
  buildDoneRunItems,
  buildQueuedMessageItems,
  buildRunQueueView,
  formatQueueDuration,
  isHeartbeatQueueRun,
} from "@/lib/run-queue-view";
import { RUN_QUEUE_SHOW_HEARTBEATS_STORAGE_KEY } from "@/lib/panel-view-preferences";

vi.mock("@/lib/router", async () => {
  const rr = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...rr };
});

const mocks = vi.hoisted(() => ({
  liveRunsForCompany: vi.fn(),
  listRuns: vi.fn(),
  cancelRun: vi.fn(),
  agentsList: vi.fn(),
  chatsList: vi.fn(),
  issuesGet: vi.fn(),
  issueSummaries: vi.fn(),
  listComments: vi.fn(),
  getQueuedComments: vi.fn(),
  steerQueuedComment: vi.fn(),
  interruptQueuedComments: vi.fn(),
  discardQueuedComment: vi.fn(),
  updateIssue: vi.fn(),
  getGeneral: vi.fn(),
  getRunQueuePause: vi.fn(),
  updateRunQueuePause: vi.fn(),
  setBreadcrumbs: vi.fn(),
  pushToast: vi.fn(),
}));

vi.mock("@/api/heartbeats", () => ({
  heartbeatsApi: {
    liveRunsForCompany: mocks.liveRunsForCompany,
    list: mocks.listRuns,
    cancel: mocks.cancelRun,
  },
}));
vi.mock("@/api/agents", () => ({
  agentsApi: { list: mocks.agentsList },
}));
vi.mock("@/api/agentChats", () => ({
  agentChatsApi: { list: mocks.chatsList },
}));
vi.mock("@/api/issues", () => ({
  issuesApi: {
    get: mocks.issuesGet,
    summaries: mocks.issueSummaries,
    listComments: mocks.listComments,
    getQueuedComments: mocks.getQueuedComments,
    steerQueuedComment: mocks.steerQueuedComment,
    interruptQueuedComments: mocks.interruptQueuedComments,
    discardQueuedComment: mocks.discardQueuedComment,
    update: mocks.updateIssue,
  },
}));
vi.mock("@/api/instanceSettings", () => ({
  instanceSettingsApi: {
    getGeneral: mocks.getGeneral,
    getRunQueuePause: mocks.getRunQueuePause,
    updateRunQueuePause: mocks.updateRunQueuePause,
  },
}));
vi.mock("@/context/BreadcrumbContext", () => ({
  useBreadcrumbs: () => ({ setBreadcrumbs: mocks.setBreadcrumbs }),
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

import { RunQueue } from "./RunQueue";

const ceoAgent = {
  id: "agent-ceo",
  companyId: companyAlpha.id,
  name: "Director",
  urlKey: "director",
  role: "ceo",
  reportsTo: null,
  status: "idle",
} as Agent;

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

function makeDoneRun(overrides: Partial<HeartbeatRun>): HeartbeatRun {
  return {
    id: "done-1",
    companyId: companyAlpha.id,
    agentId: engAgent.id,
    scopeKind: "issue",
    issueId: "issue-done-1",
    invocationSource: "assignment",
    triggerDetail: null,
    status: "succeeded",
    responsibleUserId: null,
    startedAt: new Date("2026-01-01T00:00:00Z"),
    finishedAt: new Date("2026-01-01T00:01:30Z"),
    error: null,
    wakeupRequestId: null,
    exitCode: 0,
    signal: null,
    usageJson: null,
    resultJson: null,
    sessionIdBefore: null,
    sessionIdAfter: null,
    logStore: null,
    logRef: null,
    logBytes: null,
    logSha256: null,
    logCompressed: false,
    stdoutExcerpt: null,
    stderrExcerpt: null,
    errorCode: null,
    externalRunId: null,
    processPid: null,
    processStartedAt: null,
    lastOutputAt: null,
    lastOutputSeq: 0,
    lastOutputStream: null,
    lastOutputBytes: null,
    retryOfRunId: null,
    processLossRetryCount: 0,
    livenessState: null,
    livenessReason: null,
    continuationAttempt: 0,
    lastUsefulActionAt: null,
    nextAction: null,
    contextSnapshot: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:01:30Z"),
    ...overrides,
  };
}

describe("buildRunQueueView & buildQueuedMessageItems", () => {
  it("maps permanent and parallel slots, assigns backend priority positions, and orders waiting runs newest-first", () => {
    const view = buildRunQueueView({
      companies: [companyAlpha, companyBeta],
      runsByCompanyId: new Map([
        [
          companyAlpha.id,
          [
            makeRun({
              id: "r-worker",
              status: "running",
              agentId: engAgent.id,
              agentName: engAgent.name,
              issueId: "issue-1",
              startedAt: "2026-01-01T00:00:00Z",
            }),
            makeRun({
              id: "r-ceo-chat",
              status: "running",
              invocationSource: "on_demand",
              triggerDetail: "manual",
              agentId: ceoAgent.id,
              agentName: ceoAgent.name,
              issueId: "chat-ceo",
              startedAt: "2026-01-01T00:01:00Z",
            }),
            makeRun({
              id: "r-bg-old",
              status: "queued",
              startedAt: null,
              createdAt: "2026-01-01T00:01:00Z",
              agentId: engAgent.id,
              agentName: engAgent.name,
              issueId: "issue-2",
            }),
            makeRun({
              id: "r-board",
              status: "queued",
              invocationSource: "on_demand",
              triggerDetail: "manual",
              startedAt: null,
              createdAt: "2026-01-01T00:03:00Z",
              agentId: engAgent.id,
              agentName: engAgent.name,
              issueId: "issue-3",
            }),
          ],
        ],
        [
          companyBeta.id,
          [
            makeRun({
              id: "r-beta-bg",
              status: "queued",
              startedAt: null,
              createdAt: "2026-01-01T00:02:00Z",
              agentId: betaAgent.id,
              agentName: betaAgent.name,
              issueId: "issue-b1",
            }),
          ],
        ],
      ]),
      agentsByCompanyId: new Map([
        [companyAlpha.id, [ceoAgent, engAgent]],
        [companyBeta.id, [betaAgent]],
      ]),
      chatsByCompanyId: new Map([
        [companyAlpha.id, [{ id: "chat-ceo", conversationAgentId: ceoAgent.id }]],
        [companyBeta.id, []],
      ]),
      issuesById: new Map([
        ["issue-1", { id: "issue-1", identifier: "ALP-1", title: "Build parser" }],
        ["issue-2", { id: "issue-2", identifier: "ALP-2", title: "Write tests" }],
        ["issue-3", { id: "issue-3", identifier: "ALP-3", title: "Fix layout" }],
        ["issue-b1", { id: "issue-b1", identifier: "BET-9", title: "Draft summary" }],
      ]),
      effectiveLimit: 1,
    });

    expect(view.slots).toHaveLength(2);
    expect(view.slots[0]?.kind).toBe("base");
    expect(view.slots[0]?.item?.id).toBe("r-worker");
    expect(view.slots[0]?.item?.href).toBe("/ALP/issues/issue-1");
    expect(view.slots[1]?.kind).toBe("parallel");
    expect(view.slots[1]?.item?.id).toBe("r-ceo-chat");
    expect(view.slots[1]?.item?.href).toBe("/ALP/chats/director");

    // Displayed newest-first (00:03 -> 00:02 -> 00:01) while keeping real priority queuePosition (#1 = next up).
    expect(view.queued.map((item) => item.id)).toEqual([
      "r-board",
      "r-beta-bg",
      "r-bg-old",
    ]);
    expect(view.queued.map((item) => item.queuePosition)).toEqual([1, 3, 2]);
    expect(view.queued[1]?.href).toBe("/BET/issues/issue-b1");
  });

  it("shows 1 permanent + 3 parallel slots at a limit of 4", () => {
    const view = buildRunQueueView({
      companies: [companyAlpha],
      runsByCompanyId: new Map([
        [
          companyAlpha.id,
          [
            makeRun({
              id: "r-base",
              status: "running",
              agentId: engAgent.id,
              agentName: engAgent.name,
              issueId: "issue-1",
              startedAt: "2026-01-01T00:00:00Z",
            }),
            makeRun({
              id: "r-parallel",
              status: "running",
              agentId: engAgent.id,
              agentName: engAgent.name,
              issueId: "issue-2",
              startedAt: "2026-01-01T00:01:00Z",
            }),
          ],
        ],
      ]),
      agentsByCompanyId: new Map([[companyAlpha.id, [ceoAgent, engAgent]]]),
      chatsByCompanyId: new Map([[companyAlpha.id, []]]),
      issuesById: new Map([
        ["issue-1", { id: "issue-1", identifier: "ALP-1", title: "Base task" }],
        ["issue-2", { id: "issue-2", identifier: "ALP-2", title: "Parallel task", parallelizable: true }],
      ]),
      effectiveLimit: 4,
    });
    expect(view.slots).toHaveLength(4);
    expect(view.slots.map((slot) => slot.kind)).toEqual(["base", "parallel", "parallel", "parallel"]);
    expect(view.slots[0]?.item?.id).toBe("r-base");
    expect(view.slots[1]?.item?.id).toBe("r-parallel");
    expect(view.slots[1]?.item?.parallelizable).toBe(true);
    expect(view.slots[2]?.item).toBeNull();
    expect(view.slots[3]?.item).toBeNull();
  });

  it("places the latest queued item above #1 when #1 was queued earlier", () => {
    const view = buildRunQueueView({
      companies: [companyAlpha],
      runsByCompanyId: new Map([
        [
          companyAlpha.id,
          [
            makeRun({
              id: "r-first",
              status: "queued",
              startedAt: null,
              createdAt: "2026-01-01T00:01:00Z",
              issueId: "issue-1",
            }),
            makeRun({
              id: "r-second",
              status: "queued",
              startedAt: null,
              createdAt: "2026-01-01T00:02:00Z",
              issueId: "issue-2",
            }),
            makeRun({
              id: "r-latest",
              status: "queued",
              startedAt: null,
              createdAt: "2026-01-01T00:03:00Z",
              issueId: "issue-3",
            }),
          ],
        ],
      ]),
      agentsByCompanyId: new Map([[companyAlpha.id, [engAgent]]]),
      chatsByCompanyId: new Map([[companyAlpha.id, []]]),
      issuesById: new Map(),
      effectiveLimit: 1,
    });

    expect(view.queued.map((item) => item.id)).toEqual(["r-latest", "r-second", "r-first"]);
    expect(view.queued.map((item) => item.queuePosition)).toEqual([3, 2, 1]);
  });

  it("collects pending queued messages across chats and tasks while excluding first-turn sealed comments", () => {
    const queue: IssueQueuedCommentQueue = {
      issueId: "chat-ceo",
      queueId: "queue-1",
      state: "deferred",
      targetRunId: "run-live-1",
      revision: "rev-1",
      protocol: "legacy",
      steeringDisposition: "available",
      executionWait: { reason: "slot_busy", message: "Waiting for current tool call" },
      firstTurnCommentIds: ["c-sealed"],
      entries: [
        {
          position: 1,
          canEdit: false,
          canDiscard: false,
          comment: {
            id: "c-sealed",
            companyId: companyAlpha.id,
            issueId: "chat-ceo",
            authorAgentId: null,
            authorUserId: "user-1",
            body: "Already sealed into turn 1",
            createdAt: new Date("2026-01-01T00:00:00Z"),
            updatedAt: new Date("2026-01-01T00:00:00Z"),
          } as IssueComment,
        },
        {
          position: 2,
          canEdit: true,
          canDiscard: true,
          comment: {
            id: "c-pending",
            companyId: companyAlpha.id,
            issueId: "chat-ceo",
            authorAgentId: null,
            authorUserId: "user-1",
            body: "Switch focus to the parser bug first",
            createdAt: new Date("2026-01-01T00:02:00Z"),
            updatedAt: new Date("2026-01-01T00:02:00Z"),
          } as IssueComment,
        },
      ],
    };

    const messages = buildQueuedMessageItems({
      companies: [companyAlpha],
      agentsByCompanyId: new Map([[companyAlpha.id, [ceoAgent]]]),
      chatsByCompanyId: new Map([[companyAlpha.id, [{ id: "chat-ceo", conversationAgentId: ceoAgent.id }]]]),
      issuesById: new Map(),
      queuedCommentsByIssueId: new Map([["chat-ceo", queue]]),
      companyIdByIssueId: new Map([["chat-ceo", companyAlpha.id]]),
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]?.commentId).toBe("c-pending");
    expect(messages[0]?.location).toBe("chat");
    expect(messages[0]?.targetLabel).toBe("Chat with Director");
    expect(messages[0]?.href).toBe("/ALP/chats/director");
    expect(messages[0]?.steeringDisposition).toBe("available");
  });

  it("formats elapsed and waiting durations cleanly", () => {
    const base = Date.parse("2026-01-01T01:00:00Z");
    expect(formatQueueDuration("2026-01-01T00:59:25Z", base)).toBe("35s");
    expect(formatQueueDuration("2026-01-01T00:55:45Z", base)).toBe("4m 15s");
    expect(formatQueueDuration("2025-12-31T23:45:00Z", base)).toBe("1h 15m");
  });

  it("filters standalone and timer heartbeats when showHeartbeats is false while keeping true slot occupancy and queue positions", () => {
    expect(isHeartbeatQueueRun({ location: "run", invocationSource: "timer" })).toBe(true);
    expect(isHeartbeatQueueRun({ location: "run", invocationSource: "on_demand" })).toBe(true);
    expect(isHeartbeatQueueRun({ location: "task", invocationSource: "timer" })).toBe(true);
    expect(isHeartbeatQueueRun({ location: "task", invocationSource: "assignment" })).toBe(false);
    expect(isHeartbeatQueueRun({ location: "chat", invocationSource: "on_demand" })).toBe(false);

    const commonInput = {
      companies: [companyAlpha],
      runsByCompanyId: new Map([
        [
          companyAlpha.id,
          [
            makeRun({
              id: "r-hb-running",
              status: "running",
              invocationSource: "timer",
              triggerDetail: "system",
              agentId: engAgent.id,
              agentName: engAgent.name,
              issueId: null,
              startedAt: "2026-01-01T00:00:00Z",
            }),
            makeRun({
              id: "r-ceo-chat",
              status: "running",
              invocationSource: "on_demand",
              triggerDetail: "manual",
              agentId: ceoAgent.id,
              agentName: ceoAgent.name,
              issueId: "chat-ceo",
              startedAt: "2026-01-01T00:01:00Z",
            }),
            makeRun({
              id: "r-hb-queued",
              status: "queued",
              invocationSource: "timer",
              triggerDetail: "system",
              startedAt: null,
              createdAt: "2026-01-01T00:01:00Z",
              agentId: engAgent.id,
              agentName: engAgent.name,
              issueId: null,
            }),
            makeRun({
              id: "r-task-queued",
              status: "queued",
              invocationSource: "assignment",
              startedAt: null,
              createdAt: "2026-01-01T00:02:00Z",
              agentId: engAgent.id,
              agentName: engAgent.name,
              issueId: "issue-2",
            }),
          ],
        ],
      ]),
      agentsByCompanyId: new Map([[companyAlpha.id, [ceoAgent, engAgent]]]),
      chatsByCompanyId: new Map([
        [companyAlpha.id, [{ id: "chat-ceo", conversationAgentId: ceoAgent.id }]],
      ]),
      issuesById: new Map([
        ["issue-2", { id: "issue-2", identifier: "ALP-2", title: "Write tests" }],
      ]),
      effectiveLimit: 1,
    };

    const shown = buildRunQueueView({ ...commonInput, showHeartbeats: true });
    expect(shown.totalHeartbeatCount).toBe(2);
    expect(shown.hiddenHeartbeatCount).toBe(0);
    expect(shown.running.map((r) => r.id)).toEqual(["r-hb-running", "r-ceo-chat"]);
    expect(shown.queued.map((r) => r.id)).toEqual(["r-task-queued", "r-hb-queued"]);
    expect(shown.queued.map((r) => r.queuePosition)).toEqual([2, 1]);

    const hidden = buildRunQueueView({ ...commonInput, showHeartbeats: false });
    expect(hidden.totalHeartbeatCount).toBe(2);
    expect(hidden.hiddenRunningHeartbeatCount).toBe(1);
    expect(hidden.hiddenQueuedHeartbeatCount).toBe(1);
    expect(hidden.hiddenHeartbeatCount).toBe(2);
    expect(hidden.running.map((r) => r.id)).toEqual(["r-ceo-chat"]);
    expect(hidden.queued.map((r) => r.id)).toEqual(["r-task-queued"]);
    // Real backend dispatch position (#2 behind the hidden #1 heartbeat) is preserved.
    expect(hidden.queued[0]?.queuePosition).toBe(2);
    // Permanent slot 1 stays truthfully marked as occupied by a hidden heartbeat, while the parallel slot keeps CEO chat.
    expect(hidden.slots).toHaveLength(2);
    expect(hidden.slots[0]?.kind).toBe("base");
    expect(hidden.slots[0]?.item).toBeNull();
    expect(hidden.slots[0]?.hiddenHeartbeat).toBe(true);
    expect(hidden.slots[1]?.kind).toBe("parallel");
    expect(hidden.slots[1]?.item?.id).toBe("r-ceo-chat");

    // Unlimited capacity hides heartbeat slots cleanly without leaving busy placeholders.
    const unlimitedHidden = buildRunQueueView({
      ...commonInput,
      effectiveLimit: null,
      showHeartbeats: false,
    });
    expect(unlimitedHidden.slots).toHaveLength(1);
    expect(unlimitedHidden.slots[0]?.item?.id).toBe("r-ceo-chat");
  });

  it("builds a newest-first completed run log across companies and respects the heartbeats filter", () => {
    const recentRuns = new Map<string, HeartbeatRun[]>([
      [
        companyAlpha.id,
        [
          makeDoneRun({
            id: "still-running",
            status: "running",
            finishedAt: null,
          }),
          makeDoneRun({
            id: "done-old-task",
            status: "succeeded",
            issueId: "issue-10",
            startedAt: new Date("2026-01-01T00:01:00Z"),
            finishedAt: new Date("2026-01-01T00:02:15Z"),
            createdAt: new Date("2026-01-01T00:01:00Z"),
          }),
          makeDoneRun({
            id: "done-hb",
            status: "succeeded",
            scopeKind: "company",
            issueId: null,
            invocationSource: "timer",
            triggerDetail: "system",
            startedAt: new Date("2026-01-01T00:03:00Z"),
            finishedAt: new Date("2026-01-01T00:03:10Z"),
            createdAt: new Date("2026-01-01T00:03:00Z"),
          }),
          makeDoneRun({
            id: "done-chat-fail",
            status: "failed",
            agentId: ceoAgent.id,
            issueId: "chat-ceo",
            invocationSource: "on_demand",
            error: "Local model timed out",
            startedAt: new Date("2026-01-01T00:04:00Z"),
            finishedAt: new Date("2026-01-01T00:05:00Z"),
            createdAt: new Date("2026-01-01T00:04:00Z"),
          }),
        ],
      ],
      [
        companyBeta.id,
        [
          makeDoneRun({
            id: "done-beta-cancelled",
            companyId: companyBeta.id,
            agentId: betaAgent.id,
            issueId: "issue-b2",
            status: "cancelled",
            startedAt: new Date("2026-01-01T00:02:00Z"),
            finishedAt: new Date("2026-01-01T00:02:30Z"),
            createdAt: new Date("2026-01-01T00:02:00Z"),
          }),
        ],
      ],
    ]);

    const common = {
      companies: [companyAlpha, companyBeta],
      recentRunsByCompanyId: recentRuns,
      agentsByCompanyId: new Map([
        [companyAlpha.id, [ceoAgent, engAgent]],
        [companyBeta.id, [betaAgent]],
      ]),
      chatsByCompanyId: new Map([
        [companyAlpha.id, [{ id: "chat-ceo", conversationAgentId: ceoAgent.id }]],
        [companyBeta.id, []],
      ]),
      issuesById: new Map([
        ["issue-10", { id: "issue-10", identifier: "ALP-10", title: "Ship log view" }],
        ["issue-b2", { id: "issue-b2", identifier: "BET-2", title: "Audit metrics" }],
      ]),
    };

    const shown = buildDoneRunItems({ ...common, showHeartbeats: true });
    expect(shown.totalDoneCount).toBe(4);
    expect(shown.hiddenDoneHeartbeatCount).toBe(0);
    expect(shown.items.map((item) => item.id)).toEqual([
      "done-chat-fail",
      "done-hb",
      "done-beta-cancelled",
      "done-old-task",
    ]);
    expect(shown.items[0]?.href).toBe("/ALP/chats/director");
    expect(shown.items[0]?.durationMs).toBe(60_000);
    expect(shown.items[1]?.href).toBe("/ALP/agents/engineer/runs/done-hb");
    expect(shown.items[3]?.href).toBe("/ALP/issues/issue-10");
    expect(shown.items[3]?.durationMs).toBe(75_000);

    const hidden = buildDoneRunItems({ ...common, showHeartbeats: false });
    expect(hidden.hiddenDoneHeartbeatCount).toBe(1);
    expect(hidden.items.map((item) => item.id)).toEqual([
      "done-chat-fail",
      "done-beta-cancelled",
      "done-old-task",
    ]);
  });
});

describe("RunQueue page", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    localStorage.clear();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    vi.clearAllMocks();

    mocks.getGeneral.mockResolvedValue({ maxConcurrentAgentRuns: 1 });
    mocks.getRunQueuePause.mockResolvedValue({
      state: "running",
      paused: false,
      mode: "after_tool_call",
      requestedAt: null,
      activeRunCount: 1,
      pausedRunIds: [],
      waitingRunCount: 1,
    });
    mocks.updateRunQueuePause.mockResolvedValue({
      state: "pausing",
      paused: true,
      mode: "after_tool_call",
      requestedAt: "2026-01-01T00:05:00Z",
      activeRunCount: 1,
      pausedRunIds: [],
      waitingRunCount: 1,
    });
    mocks.agentsList.mockImplementation(async (companyId: string) =>
      companyId === companyAlpha.id ? [ceoAgent, engAgent] : [betaAgent],
    );
    mocks.chatsList.mockImplementation(async (companyId: string) =>
      companyId === companyAlpha.id
        ? [{ id: "chat-ceo", companyId: companyAlpha.id, conversationAgentId: ceoAgent.id } as Issue]
        : [],
    );
    mocks.issuesGet.mockImplementation(async (issueId: string) => ({
      id: issueId,
      companyId: issueId === "issue-1" ? companyAlpha.id : companyBeta.id,
      identifier: issueId === "issue-1" ? "ALP-1" : "BET-9",
      title: issueId === "issue-1" ? "Active build task" : "Queued research task",
      assigneeAgentId: issueId === "issue-1" ? engAgent.id : betaAgent.id,
    }));
    mocks.listComments.mockImplementation(async (issueId: string) =>
      issueId === "issue-b1"
        ? [
            {
              id: "comment-trigger-1",
              body: "Please summarize the latest benchmarks",
              createdAt: "2026-01-01T00:02:00Z",
            },
          ]
        : [],
    );
    mocks.getQueuedComments.mockImplementation(async (issueId: string) => {
      if (issueId === "chat-ceo") {
        return {
          issueId: "chat-ceo",
          queueId: "queue-ceo-1",
          state: "deferred",
          targetRunId: "r-active",
          revision: "rev-9",
          protocol: "legacy",
          steeringDisposition: "available",
          executionWait: { reason: "slot_busy", message: "Waiting for inference slot" },
          entries: [
            {
              position: 1,
              canEdit: true,
              canDiscard: true,
              comment: {
                id: "msg-queued-1",
                companyId: companyAlpha.id,
                issueId: "chat-ceo",
                authorAgentId: null,
                authorUserId: "board-user",
                body: "Pause refactoring and check the queue view",
                createdAt: "2026-01-01T00:03:00Z",
                updatedAt: "2026-01-01T00:03:00Z",
              },
            },
          ],
        } as unknown as IssueQueuedCommentQueue;
      }
      return {
        issueId,
        queueId: null,
        state: null,
        targetRunId: null,
        revision: "0",
        protocol: "legacy",
        steeringDisposition: "unsupported",
        entries: [],
      } as IssueQueuedCommentQueue;
    });
    mocks.cancelRun.mockResolvedValue({ id: "r-queued", status: "cancelled" });
    mocks.updateIssue.mockResolvedValue({});
    mocks.listRuns.mockResolvedValue([]);
    mocks.issueSummaries.mockResolvedValue([]);
    mocks.steerQueuedComment.mockResolvedValue({});
    mocks.interruptQueuedComments.mockResolvedValue({});
    mocks.discardQueuedComment.mockResolvedValue({});
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("renders slots, queued messages with metadata & steer/send/discard actions, and queued runs with metadata", async () => {
    mocks.liveRunsForCompany.mockImplementation(async (companyId: string) => {
      if (companyId === companyAlpha.id) {
        return [
          makeRun({
            id: "r-active",
            status: "running",
            agentId: engAgent.id,
            agentName: engAgent.name,
            issueId: "issue-1",
            currentToolName: "edit",
            runtimeMode: "legacy",
            logBytes: 4096,
          }),
        ];
      }
      return [
        makeRun({
          id: "r-queued",
          status: "queued",
          startedAt: null,
          agentId: betaAgent.id,
          agentName: betaAgent.name,
          issueId: "issue-b1",
          contextWakeCommentId: "comment-trigger-1",
          wakeupRequestId: "wake-999",
        }),
      ];
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <RunQueue />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 35));
    });

    expect(container.querySelector('[data-testid="queue-running-count"]')?.textContent).toBe("1");
    expect(container.querySelector('[data-testid="queue-messages-count"]')?.textContent).toBe("1");
    expect(container.querySelector('[data-testid="queue-waiting-count"]')?.textContent).toBe("1");

    // Queued message renders body, actions, and expandable metadata
    const msgCard = container.querySelector('[data-testid="queued-message-msg-queued-1"]');
    expect(msgCard).not.toBeNull();
    expect(msgCard?.textContent).toContain("Pause refactoring and check the queue view");
    expect(msgCard?.textContent).toContain("Chat with Director");
    expect(msgCard?.textContent).toContain("Live steer ready");

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="queued-message-meta-toggle-msg-queued-1"]')?.click();
    });
    const msgMeta = container.querySelector('[data-testid="queued-message-meta-msg-queued-1"]');
    expect(msgMeta?.textContent).toContain("queue-ce");
    expect(msgMeta?.textContent).toContain("Waiting for inference slot");

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="queued-message-steer-msg-queued-1"]')?.click();
    });
    expect(mocks.steerQueuedComment).toHaveBeenCalledWith("chat-ceo", "msg-queued-1", {
      queueId: "queue-ceo-1",
      targetRunId: "r-active",
      revision: "rev-9",
    });

    // Waiting run renders triggering comment preview + expandable metadata
    const queuedRow = container.querySelector('[data-testid="queue-item-r-queued"]');
    expect(queuedRow?.textContent).toContain("#1");
    expect(queuedRow?.textContent).toContain("Next up");
    expect(queuedRow?.textContent).toContain("Please summarize the latest benchmarks");

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="queue-item-meta-toggle-r-queued"]')?.click();
    });
    const runMeta = container.querySelector('[data-testid="queue-item-meta-r-queued"]');
    expect(runMeta?.textContent).toContain("wake-999");
    expect(runMeta?.textContent).toContain("pi_local");

    // Cancel queued run
    const cancelButton = queuedRow?.querySelector<HTMLButtonElement>(
      'button[aria-label="Cancel queued run for Researcher"]',
    );
    await act(async () => {
      cancelButton?.click();
    });
    expect(mocks.cancelRun).toHaveBeenCalledWith("r-queued");

    // Pause control shows normal working state and triggers pause on click
    const pauseToggle = container.querySelector<HTMLButtonElement>('[data-testid="queue-pause-toggle"]');
    expect(pauseToggle?.getAttribute("data-pause-state")).toBe("running");
    expect(pauseToggle?.textContent).toContain("Working · Pause");

    await act(async () => {
      pauseToggle?.click();
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    expect(mocks.updateRunQueuePause).toHaveBeenCalledWith({ paused: true });
    expect(container.querySelector('[data-testid="queue-pause-toggle"]')?.getAttribute("data-pause-state")).toBe("pausing");
    expect(container.querySelector('[data-testid="queue-pause-toggle"]')?.textContent).toContain("Pausing…");
    expect(container.querySelector('[data-testid="queue-pause-banner"]')?.textContent).toContain(
      "Waiting for pause to kick in",
    );
  });

  it("toggles parallelizable on a queued task run", async () => {
    mocks.issuesGet.mockImplementation(async (issueId: string) => ({
      id: issueId,
      companyId: companyBeta.id,
      identifier: "BET-9",
      title: "Queued research task",
      assigneeAgentId: betaAgent.id,
      parallelizable: false,
    }));
    mocks.liveRunsForCompany.mockImplementation(async (companyId: string) =>
      companyId === companyBeta.id
        ? [
            makeRun({
              id: "r-queued",
              status: "queued",
              startedAt: null,
              agentId: betaAgent.id,
              agentName: betaAgent.name,
              issueId: "issue-b1",
            }),
          ]
        : [],
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <RunQueue />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 35));
    });
    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-testid="queue-item-parallelizable-toggle-r-queued"]',
    );
    expect(toggle).not.toBeNull();
    expect(toggle?.textContent).toContain("Make parallelizable");
    await act(async () => {
      toggle?.click();
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    expect(mocks.updateIssue).toHaveBeenCalledWith("issue-b1", { parallelizable: true });
  });

  it("unmarks parallelizable by clicking the pill on a running slot", async () => {
    mocks.issuesGet.mockImplementation(async (issueId: string) => ({
      id: issueId,
      companyId: companyAlpha.id,
      identifier: "ALP-1",
      title: "Active build task",
      assigneeAgentId: engAgent.id,
      parallelizable: true,
    }));
    mocks.liveRunsForCompany.mockImplementation(async (companyId: string) =>
      companyId === companyAlpha.id
        ? [
            makeRun({
              id: "r-active",
              status: "running",
              agentId: engAgent.id,
              agentName: engAgent.name,
              issueId: "issue-1",
            }),
          ]
        : [],
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <RunQueue />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 35));
    });
    const pill = container.querySelector<HTMLButtonElement>(
      '[data-testid="queue-slot-parallelizable-toggle-r-active"]',
    );
    expect(pill).not.toBeNull();
    expect(pill?.tagName).toBe("BUTTON");
    expect(pill?.getAttribute("aria-pressed")).toBe("true");
    expect(pill?.textContent).toContain("Parallelizable");
    await act(async () => {
      pill?.click();
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    expect(mocks.updateIssue).toHaveBeenCalledWith("issue-1", { parallelizable: false });
  });

  it("indicates paused state, marks parked active slot, and resumes when Play is pressed", async () => {
    mocks.liveRunsForCompany.mockImplementation(async (companyId: string) => {
      if (companyId === companyAlpha.id) {
        return [
          makeRun({
            id: "r-active",
            status: "running",
            agentId: engAgent.id,
            agentName: engAgent.name,
            issueId: "issue-1",
            currentToolName: "bash",
          }),
        ];
      }
      return [];
    });
    mocks.getRunQueuePause.mockResolvedValue({
      state: "paused",
      paused: true,
      mode: "after_tool_call",
      requestedAt: "2026-01-01T00:05:00Z",
      activeRunCount: 1,
      pausedRunIds: ["r-active"],
      waitingRunCount: 0,
    });
    mocks.updateRunQueuePause.mockResolvedValue({
      state: "running",
      paused: false,
      mode: "after_tool_call",
      requestedAt: null,
      activeRunCount: 1,
      pausedRunIds: [],
      waitingRunCount: 1,
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <RunQueue />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 35));
    });

    const pauseToggle = container.querySelector<HTMLButtonElement>('[data-testid="queue-pause-toggle"]');
    expect(pauseToggle?.getAttribute("data-pause-state")).toBe("paused");
    expect(pauseToggle?.textContent).toContain("Paused · Play");
    expect(container.querySelector('[data-testid="queue-slot-paused-badge-r-active"]')?.textContent).toContain(
      "Paused after tool call",
    );
    expect(container.querySelector('[data-testid="queue-pause-banner"]')?.textContent).toContain(
      "Execution is paused",
    );

    await act(async () => {
      pauseToggle?.click();
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    expect(mocks.updateRunQueuePause).toHaveBeenCalledWith({ paused: false });
    expect(container.querySelector('[data-testid="queue-pause-toggle"]')?.getAttribute("data-pause-state")).toBe("running");
    expect(container.querySelector('[data-testid="queue-pause-banner"]')).toBeNull();
  });

  it("toggles displaying or hiding heartbeat runs and persists the preference", async () => {
    mocks.liveRunsForCompany.mockImplementation(async (companyId: string) => {
      if (companyId === companyAlpha.id) {
        return [
          makeRun({
            id: "r-hb-active",
            status: "running",
            invocationSource: "timer",
            triggerDetail: "system",
            agentId: engAgent.id,
            agentName: engAgent.name,
            issueId: null,
          }),
          makeRun({
            id: "r-hb-queued",
            status: "queued",
            invocationSource: "timer",
            triggerDetail: "system",
            startedAt: null,
            createdAt: "2026-01-01T00:01:00Z",
            agentId: ceoAgent.id,
            agentName: ceoAgent.name,
            issueId: null,
          }),
        ];
      }
      return [];
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <RunQueue />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 35));
    });

    const toggle = container.querySelector<HTMLButtonElement>('[data-testid="queue-toggle-heartbeats"]');
    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute("aria-checked")).toBe("true");
    expect(container.querySelector('[data-testid="queue-heartbeats-count"]')?.textContent).toBe("2");
    expect(container.querySelector('[data-testid="queue-running-count"]')?.textContent).toBe("1");
    expect(container.querySelector('[data-testid="queue-waiting-count"]')?.textContent).toBe("1");
    expect(container.querySelector('[data-testid="queue-waiting-heading"]')?.textContent).toBe(
      "Waiting Run Queue (1)",
    );
    expect(container.querySelector('[data-testid="queue-item-r-hb-queued"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="queue-slot-base-1"]')?.getAttribute("data-slot-state")).toBe("occupied");

    // Hide heartbeats
    await act(async () => {
      toggle?.click();
    });

    expect(toggle?.getAttribute("aria-checked")).toBe("false");
    expect(localStorage.getItem(RUN_QUEUE_SHOW_HEARTBEATS_STORAGE_KEY)).toBe("false");
    expect(container.querySelector('[data-testid="queue-running-count"]')?.textContent).toBe("0");
    expect(container.querySelector('[data-testid="queue-waiting-count"]')?.textContent).toBe("0");
    expect(container.querySelector('[data-testid="queue-waiting-heading"]')?.textContent).toBe(
      "Waiting Run Queue (0 · filtered)",
    );
    expect(container.querySelector('[data-testid="queue-running-hidden-heartbeats"]')?.textContent).toContain("+1 heartbeat hidden");
    expect(container.querySelector('[data-testid="queue-waiting-hidden-heartbeats"]')?.textContent).toContain("+1 heartbeat hidden");
    expect(container.querySelector('[data-testid="queue-item-r-hb-queued"]')).toBeNull();
    const workerSlot = container.querySelector('[data-testid="queue-slot-base-1"]');
    expect(workerSlot?.getAttribute("data-slot-state")).toBe("hidden-heartbeat");
    expect(workerSlot?.textContent).toContain("Occupied by a hidden heartbeat.");

    // Empty waiting queue offers a one-click button to show heartbeats again
    const emptyShowBtn = container.querySelector<HTMLButtonElement>('[data-testid="queue-empty-show-heartbeats"]');
    expect(emptyShowBtn).not.toBeNull();

    // Unmount and remount to confirm preference persisted across navigation
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    const secondQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={secondQueryClient}>
          <MemoryRouter>
            <RunQueue />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 35));
    });

    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="queue-toggle-heartbeats"]')?.getAttribute("aria-checked"),
    ).toBe("false");
    expect(container.querySelector('[data-testid="queue-item-r-hb-queued"]')).toBeNull();

    // Clicking "Show heartbeats" inside the empty state restores heartbeats
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="queue-empty-show-heartbeats"]')?.click();
    });

    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="queue-toggle-heartbeats"]')?.getAttribute("aria-checked"),
    ).toBe("true");
    expect(container.querySelector('[data-testid="queue-waiting-heading"]')?.textContent).toBe(
      "Waiting Run Queue (1)",
    );
    expect(localStorage.getItem(RUN_QUEUE_SHOW_HEARTBEATS_STORAGE_KEY)).toBe("true");
    expect(container.querySelector('[data-testid="queue-item-r-hb-queued"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="queue-slot-base-1"]')?.getAttribute("data-slot-state")).toBe("occupied");

    // Clicking the surrounding label also toggles cleanly without double-firing
    const labelEl = container.querySelector<HTMLLabelElement>('label[for="queue-show-heartbeats-toggle"]');
    expect(labelEl).not.toBeNull();
    await act(async () => {
      labelEl?.click();
    });
    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="queue-toggle-heartbeats"]')?.getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("renders waiting runs newest-first above a divider and greyed-out clickable done runs below", async () => {
    mocks.liveRunsForCompany.mockImplementation(async (companyId: string) => {
      if (companyId === companyAlpha.id) {
        return [
          makeRun({
            id: "r-wait-older",
            status: "queued",
            startedAt: null,
            createdAt: "2026-01-01T00:01:00Z",
            agentId: engAgent.id,
            agentName: engAgent.name,
            issueId: "issue-1",
          }),
          makeRun({
            id: "r-wait-latest",
            status: "queued",
            startedAt: null,
            createdAt: "2026-01-01T00:05:00Z",
            agentId: engAgent.id,
            agentName: engAgent.name,
            issueId: "issue-b1",
          }),
        ];
      }
      return [];
    });

    mocks.listRuns.mockImplementation(async (companyId: string) => {
      if (companyId === companyAlpha.id) {
        return [
          makeDoneRun({
            id: "done-task-1",
            status: "succeeded",
            agentId: engAgent.id,
            issueId: "issue-done-1",
            startedAt: new Date("2026-01-01T00:00:00Z"),
            finishedAt: new Date("2026-01-01T00:01:30Z"),
            createdAt: new Date("2026-01-01T00:00:00Z"),
          }),
          makeDoneRun({
            id: "done-hb-1",
            status: "succeeded",
            scopeKind: "company",
            issueId: null,
            invocationSource: "timer",
            triggerDetail: "system",
            agentId: engAgent.id,
            startedAt: new Date("2026-01-01T00:02:00Z"),
            finishedAt: new Date("2026-01-01T00:02:10Z"),
            createdAt: new Date("2026-01-01T00:02:00Z"),
          }),
          makeDoneRun({
            id: "done-chat-1",
            status: "failed",
            agentId: ceoAgent.id,
            issueId: "chat-ceo",
            invocationSource: "on_demand",
            error: "Context limit exceeded",
            startedAt: new Date("2026-01-01T00:03:00Z"),
            finishedAt: new Date("2026-01-01T00:04:00Z"),
            createdAt: new Date("2026-01-01T00:03:00Z"),
          }),
        ];
      }
      return [];
    });

    mocks.issueSummaries.mockImplementation(async (companyId: string) =>
      companyId === companyAlpha.id
        ? ([
            {
              id: "issue-done-1",
              companyId: companyAlpha.id,
              identifier: "ALP-42",
              title: "Refactor queue log view",
              status: "done",
              updatedAt: new Date("2026-01-01T00:01:30Z"),
              externalConversationState: null,
            },
          ] as unknown as IssueSummary[])
        : [],
    );

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <RunQueue />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });

    // Waiting list renders latest queued item first (#2 on top, #1 Next up below)
    const waitingItems = Array.from(
      container.querySelectorAll('[data-testid="queue-waiting-list"] > [data-testid^="queue-item-"]'),
    );
    expect(waitingItems.map((el) => el.getAttribute("data-testid"))).toEqual([
      "queue-item-r-wait-latest",
      "queue-item-r-wait-older",
    ]);
    expect(waitingItems[0]?.getAttribute("data-queue-position")).toBe("2");
    expect(waitingItems[1]?.getAttribute("data-queue-position")).toBe("1");

    // Divider separates waiting todos from completed runs below
    const divider = container.querySelector('[data-testid="queue-done-divider"]');
    expect(divider?.getAttribute("role")).toBe("separator");
    expect(container.querySelector('[data-testid="queue-done-heading"]')?.textContent).toBe("Done (3)");

    // Done items render newest-finished first as clickable greyed-out links with resolved task summaries
    const doneLinks = Array.from(
      container.querySelectorAll<HTMLAnchorElement>('[data-testid="queue-done-list"] > a'),
    );
    expect(doneLinks.map((el) => el.getAttribute("data-testid"))).toEqual([
      "queue-done-item-done-chat-1",
      "queue-done-item-done-hb-1",
      "queue-done-item-done-task-1",
    ]);
    expect(doneLinks[0]?.getAttribute("href")).toBe("/ALP/chats/director");
    expect(doneLinks[0]?.textContent).toContain("Failed");
    expect(doneLinks[0]?.textContent).toContain("Context limit exceeded");
    expect(doneLinks[1]?.getAttribute("href")).toBe("/ALP/agents/engineer/runs/done-hb-1");
    expect(doneLinks[2]?.getAttribute("href")).toBe("/ALP/issues/issue-done-1");
    expect(doneLinks[2]?.textContent).toContain("ALP-42 · Refactor queue log view");
    expect(doneLinks[2]?.className).toContain("opacity-75");
    const doneTimestamp = container.querySelector<HTMLTimeElement>(
      '[data-testid="queue-done-timestamp-done-task-1"]',
    );
    expect(doneTimestamp?.getAttribute("dateTime")).toBe("2026-01-01T00:01:30.000Z");
    expect(doneTimestamp?.textContent).toMatch(/\d{2}:\d{2}:\d{2}/);

    // Hiding heartbeats filters the done list too and updates the Done divider label
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="queue-toggle-heartbeats"]')?.click();
    });

    expect(container.querySelector('[data-testid="queue-done-heading"]')?.textContent).toBe(
      "Done (2 · filtered)",
    );
    expect(container.querySelector('[data-testid="queue-done-hidden-heartbeats"]')?.textContent).toContain(
      "1 heartbeat hidden",
    );
    expect(container.querySelector('[data-testid="queue-done-item-done-hb-1"]')).toBeNull();
    expect(container.querySelector('[data-testid="queue-done-item-done-task-1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="queue-done-item-done-chat-1"]')).not.toBeNull();
  });
});
