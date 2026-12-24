import { agents, heartbeatRuns, issues, type Db } from "@paperclipai/db";
import { isUuidLike } from "@paperclipai/shared";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { maxConcurrentRunsSql } from "./timer-policy.js";
import {
  assertInstanceRunSlotFree,
  InstanceRunSlotsFull,
} from "./instance-run-slots.js";

export class AgentRunSlotsFull extends Error {
  constructor(readonly agentId: string, readonly running: number, readonly limit: number) {
    super("The agent already runs as many runs at once as it allows.");
    this.name = "AgentRunSlotsFull";
  }
}

type ClaimingRun = Pick<
  typeof heartbeatRuns.$inferSelect,
  "id" | "companyId" | "agentId" | "retryOfRunId" | "contextSnapshot" | "issueId"
> & {
  invocationSource?: string | null;
  triggerDetail?: string | null;
};

export async function assertAgentRunSlotFree(tx: Pick<Db, "select" | "execute">, run: ClaimingRun) {
  const previousRunId = (run.contextSnapshot as Record<string, unknown> | null)?.previousRunId;
  const replaced = [run.id, run.retryOfRunId, typeof previousRunId === "string" ? previousRunId : null]
    .filter((id): id is string => typeof id === "string" && isUuidLike(id));
  const [running] = await tx.select({ count: sql<number>`count(*)::int` }).from(heartbeatRuns).where(and(
    eq(heartbeatRuns.companyId, run.companyId), eq(heartbeatRuns.agentId, run.agentId), eq(heartbeatRuns.status, "running"),
    notInArray(heartbeatRuns.id, replaced)));
  const [agent] = await tx
    .select({ limit: maxConcurrentRunsSql(), role: agents.role, reportsTo: agents.reportsTo })
    .from(agents)
    .where(and(eq(agents.id, run.agentId), eq(agents.companyId, run.companyId)));
  if (!agent) return;
  const count = Number(running?.count ?? 0);
  const limit = Number(agent.limit);
  if (count >= limit) throw new AgentRunSlotsFull(run.agentId, count, limit);
  // Fork 31erGER: task runs inherit the issue's parallelizable flag. Only the
  // heartbeatRuns.issueId column counts; non-task runs use the plain limit.
  let parallelizable: boolean | undefined;
  if (run.issueId) {
    const [issue] = await tx
      .select({ parallelizable: issues.parallelizable })
      .from(issues)
      .where(and(eq(issues.id, run.issueId), eq(issues.companyId, run.companyId)))
      .limit(1);
    if (issue) parallelizable = issue.parallelizable;
  } else if (run.invocationSource === "timer") {
    // Fork 31erGER (SOF-207): non-task timer heartbeats are serial by default
    // — they wait in the queue behind any running run instead of taking a
    // parallel slot. The issue flag still wins for task-scoped timers.
    parallelizable = false;
  }
  // Fork 31erGER: instance-wide limit for every run (no express +1 bonus);
  // express/Tier 0-1 priority only affects dispatch order in queue.ts.
  try {
    await assertInstanceRunSlotFree(tx, replaced, undefined, { parallelizable });
  } catch (error) {
    if (error instanceof InstanceRunSlotsFull) throw new AgentRunSlotsFull(run.agentId, error.running, error.limit);
    throw error;
  }
}
