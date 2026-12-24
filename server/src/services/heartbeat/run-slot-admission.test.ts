import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@paperclipai/db";
import { AgentRunSlotsFull, assertAgentRunSlotFree } from "./run-slot-admission.js";

/**
 * Run-slot admission (fork 31erGER).
 *
 * SOF-207: timer heartbeats (runs with no issue) are serial by default — they
 * wait in the queue behind any running run instead of taking a parallel slot.
 * Task runs keep the issue's `parallelizable` flag; non-timer background runs
 * keep the normal instance limit.
 */

const COMPANY_ID = "22222222-2222-4222-8222-222222222222";
const AGENT_ID = "33333333-3333-4333-8333-333333333333";
const RUN_ID = "11111111-1111-4111-8111-111111111111";
const ISSUE_ID = "44444444-4444-4444-8444-444444444444";

type TestRun = {
  id: string;
  companyId: string;
  agentId: string;
  retryOfRunId: string | null;
  contextSnapshot: Record<string, unknown> | null;
  issueId: string | null;
  invocationSource?: string | null;
  triggerDetail?: string | null;
};

function makeRun(overrides: Partial<TestRun> = {}): TestRun {
  return {
    id: RUN_ID,
    companyId: COMPANY_ID,
    agentId: AGENT_ID,
    retryOfRunId: null,
    contextSnapshot: null,
    issueId: null,
    invocationSource: "timer",
    triggerDetail: "system",
    ...overrides,
  };
}

type AdmissionSpec = {
  /** running runs owned by the claiming agent (excludes the claiming run). */
  agentRunning?: number;
  /** the agent's maxConcurrentRuns. */
  agentLimit?: number;
  /** issues.parallelizable — only read when the run has an issueId. */
  issueParallelizable?: boolean;
  /** instanceSettings.general, e.g. { maxConcurrentAgentRuns: 2 }. */
  general?: Record<string, unknown>;
  /** running runs across the whole instance. */
  instanceRunning?: number;
};

/**
 * Minimal Db stand-in: each `select` consumes the next queued reply in call
 * order — agent running count, agent row, [issue row], instance settings,
 * instance running count. A reply can be awaited directly or via `.limit()`,
 * which is how drizzle exposes a single-row query.
 */
function fakeTx(run: TestRun, spec: AdmissionSpec) {
  const replies: Record<string, unknown>[][] = [
    [{ count: spec.agentRunning ?? 0 }],
    [{ limit: spec.agentLimit ?? 4, role: "engineer", reportsTo: "ceo-1" }],
  ];
  if (run.issueId) replies.push([{ parallelizable: spec.issueParallelizable ?? false }]);
  replies.push([{ general: spec.general ?? {} }]);
  replies.push([{ count: spec.instanceRunning ?? 0 }]);
  let index = 0;
  const executed: unknown[] = [];
  const tx = {
    select: () => ({
      from: () => ({
        where: () => {
          const rows = replies[index++];
          const result = Promise.resolve(rows) as Promise<unknown[]> & {
            limit: (n?: number) => Promise<unknown[]>;
          };
          result.limit = () => Promise.resolve(rows);
          return result;
        },
      }),
    }),
    execute: async (query: unknown) => {
      executed.push(query);
      return [];
    },
  };
  return { tx: tx as unknown as Db, executed };
}

describe("assertAgentRunSlotFree — timer heartbeat admission (SOF-207)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("queues a non-task timer run behind any running run (standard unlimited profile)", async () => {
    vi.stubEnv("PAPERCLIP_DEPLOYMENT_PROFILE", "standard");
    const run = makeRun();
    const { tx } = fakeTx(run, { instanceRunning: 1 });
    await expect(assertAgentRunSlotFree(tx, run)).rejects.toBeInstanceOf(AgentRunSlotsFull);
  });

  it("queues a non-task timer run even when the instance limit has room", async () => {
    vi.stubEnv("PAPERCLIP_DEPLOYMENT_PROFILE", "local");
    const run = makeRun();
    const { tx } = fakeTx(run, { general: { maxConcurrentAgentRuns: 4 }, instanceRunning: 3 });
    await expect(assertAgentRunSlotFree(tx, run)).rejects.toBeInstanceOf(AgentRunSlotsFull);
  });

  it("admits a non-task timer run when the instance is idle", async () => {
    vi.stubEnv("PAPERCLIP_DEPLOYMENT_PROFILE", "local");
    const run = makeRun();
    const { tx } = fakeTx(run, { general: { maxConcurrentAgentRuns: 4 }, instanceRunning: 0 });
    await expect(assertAgentRunSlotFree(tx, run)).resolves.toBeUndefined();
  });

  it("keeps non-timer background runs on the normal limit", async () => {
    vi.stubEnv("PAPERCLIP_DEPLOYMENT_PROFILE", "standard");
    const run = makeRun({ invocationSource: "automation" });
    const { tx } = fakeTx(run, { instanceRunning: 1 });
    await expect(assertAgentRunSlotFree(tx, run)).resolves.toBeUndefined();
  });

  it("keeps non-timer background runs under the local limit until it is full", async () => {
    vi.stubEnv("PAPERCLIP_DEPLOYMENT_PROFILE", "local");
    const run = makeRun({ invocationSource: "automation" });
    const { tx: belowLimit } = fakeTx(run, { general: { maxConcurrentAgentRuns: 4 }, instanceRunning: 3 });
    await expect(assertAgentRunSlotFree(belowLimit, run)).resolves.toBeUndefined();

    const { tx: atLimit } = fakeTx(run, { general: { maxConcurrentAgentRuns: 4 }, instanceRunning: 4 });
    await expect(assertAgentRunSlotFree(atLimit, run)).rejects.toBeInstanceOf(AgentRunSlotsFull);
  });

  it("lets a task-scoped timer run use its issue's parallelizable flag (true)", async () => {
    vi.stubEnv("PAPERCLIP_DEPLOYMENT_PROFILE", "local");
    const run = makeRun({ issueId: ISSUE_ID });
    const { tx } = fakeTx(run, { general: { maxConcurrentAgentRuns: 4 }, instanceRunning: 3, issueParallelizable: true });
    await expect(assertAgentRunSlotFree(tx, run)).resolves.toBeUndefined();
  });

  it("keeps a task-scoped timer run serial when its issue is not parallelizable", async () => {
    vi.stubEnv("PAPERCLIP_DEPLOYMENT_PROFILE", "local");
    const run = makeRun({ issueId: ISSUE_ID });
    const { tx } = fakeTx(run, { general: { maxConcurrentAgentRuns: 4 }, instanceRunning: 1, issueParallelizable: false });
    await expect(assertAgentRunSlotFree(tx, run)).rejects.toBeInstanceOf(AgentRunSlotsFull);
  });

  it("still enforces the per-agent limit before the instance check", async () => {
    vi.stubEnv("PAPERCLIP_DEPLOYMENT_PROFILE", "standard");
    const run = makeRun();
    const { tx } = fakeTx(run, { agentRunning: 4, agentLimit: 4, instanceRunning: 0 });
    await expect(assertAgentRunSlotFree(tx, run)).rejects.toBeInstanceOf(AgentRunSlotsFull);
  });
});
