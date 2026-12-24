import { and, eq, notInArray, sql } from "drizzle-orm";
import { heartbeatRuns, instanceSettings, type Db } from "@paperclipai/db";
import { effectiveMaxConcurrentAgentRuns, type DeploymentProfile } from "@paperclipai/shared";
import { resolveDeploymentProfile } from "../../lib/deployment-profile.js";

/**
 * Instance-wide run slots (fork 31erGER, local harness).
 *
 * A single local model server (llama.cpp, LM Studio) answers badly when many
 * agents call it at once. `general.maxConcurrentAgentRuns` caps how many agent
 * runs execute at the same time across all companies; the rest stay queued.
 * The per-agent `maxConcurrentRuns` still applies on top of this limit.
 *
 * Ownership: `assertAgentRunSlotFree` (run-slot-admission.ts) calls
 * `assertInstanceRunSlotFree` inside every claim transaction. A full instance
 * throws `InstanceRunSlotsFull`, which the queue treats like full agent slots
 * (the run stays queued). `queue.ts` promotes queued runs of any agent when a
 * run settles (`startNextQueuedRunsAfterRunSettled`).
 */

/** Advisory lock key that serializes instance-wide slot checks ("pclp" + 1). */
const INSTANCE_RUN_SLOT_LOCK_KEY = 0x70636c70_01;

export interface RunSlotPriorityInput {
  invocationSource?: string | null;
  triggerDetail?: string | null;
  contextSnapshot?: Record<string, unknown> | null;
  agentRole?: string | null;
  agentReportsTo?: string | null;
}

/**
 * Priority tier for cross-agent queue promotion (lower number = starts first):
 *   0 — Explicitly promoted by the board ("Send now" / interrupt / steer priority)
 *   1 — Board/user direct message to an executive / coordinator agent (CEO or root agent)
 *   2 — Any other board/user direct message (chat or comment)
 *   3 — Background work (agent-to-agent tasks, assignments, timers, continuations)
 */
export function runQueuePriorityTier(input: RunSlotPriorityInput): 0 | 1 | 2 | 3 {
  const ctx =
    input.contextSnapshot && typeof input.contextSnapshot === "object"
      ? input.contextSnapshot
      : {};
  const explicitPriority =
    ctx.prioritySlot === true ||
    ctx.steerPriority === true ||
    typeof ctx.queuedCommentInterruptId === "string" ||
    typeof ctx.interruptedRunId === "string";
  if (explicitPriority) return 0;

  const isBoardTriggered =
    input.invocationSource === "on_demand" ||
    input.triggerDetail === "manual" ||
    ctx.triggeredBy === "board" ||
    ctx.conversationChat === true;

  const isExecutiveCoordinator =
    input.agentRole === "ceo" || input.agentReportsTo === null;

  if (isBoardTriggered && isExecutiveCoordinator) return 1;
  if (isBoardTriggered) return 2;
  return 3;
}

type SettingsReader = Pick<Db, "select">;

/** Returns true when the operator has paused the instance-wide run queue. */
export function isInstanceRunQueuePaused(general: unknown): boolean {
  if (!general || typeof general !== "object" || Array.isArray(general)) return false;
  return (general as Record<string, unknown>).runQueuePaused === true;
}

async function readInstanceRunSlotPolicy(
  db: SettingsReader,
  profile: DeploymentProfile = resolveDeploymentProfile(),
): Promise<{ limit: number | null; paused: boolean }> {
  const [row] = await db
    .select({ general: instanceSettings.general })
    .from(instanceSettings)
    .where(eq(instanceSettings.singletonKey, "default"))
    .limit(1);
  const general = row?.general as Record<string, unknown> | undefined;
  const configured = general?.maxConcurrentAgentRuns;
  return {
    limit: effectiveMaxConcurrentAgentRuns(typeof configured === "number" ? configured : null, profile),
    paused: isInstanceRunQueuePaused(general),
  };
}

/** Effective instance-wide limit, or null when unlimited. */
export async function readInstanceRunLimit(
  db: SettingsReader,
  profile: DeploymentProfile = resolveDeploymentProfile(),
): Promise<number | null> {
  const policy = await readInstanceRunSlotPolicy(db, profile);
  return policy.limit;
}

export class InstanceRunSlotsFull extends Error {
  constructor(readonly running: number, readonly limit: number) {
    super("This instance already runs as many agent runs at once as it allows.");
    this.name = "InstanceRunSlotsFull";
  }
}

/**
 * Throw `InstanceRunSlotsFull` when the instance-wide limit is reached.
 * Runs inside the claim transaction. The transaction-scoped advisory lock
 * serializes concurrent claims (also across processes) until commit, so two
 * agents cannot both take the last free slot.
 *
 * `replacedRunIds` are runs the claiming run supersedes (itself, the run it
 * retries); they do not count as occupying a slot.
 *
 * Capacity is exactly `limit` for every run (fork 31erGER): express/Tier 0–1
 * dispatch priority is preserved in queue ordering, but direct messages and
 * parallelizable tasks share the same parallel slots — there is no +1 bonus.
 *
 * When `options.parallelizable` is false (fork 31erGER), the claiming run is a task
 * the operator/CEO did not declare independent: it may claim only when no other
 * run is running at all (serial), regardless of `limit`. When true, or undefined
 * for non-task runs, the normal limit logic applies.
 */
export async function assertInstanceRunSlotFree(
  tx: Pick<Db, "select" | "execute">,
  replacedRunIds: string[],
  profile: DeploymentProfile = resolveDeploymentProfile(),
  options: { parallelizable?: boolean } = {},
): Promise<void> {
  const { limit, paused } = await readInstanceRunSlotPolicy(tx, profile);
  // fork 31erGER: when the Run Queue is paused, hold all new runs (including express)
  // in the queue until the operator presses Play again.
  if (paused) throw new InstanceRunSlotsFull(0, 0);
  if (limit === null && options.parallelizable !== false) return;
  const effectiveLimit = limit ?? 0;
  await tx.execute(sql`select pg_advisory_xact_lock(${INSTANCE_RUN_SLOT_LOCK_KEY})`);
  const [running] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(heartbeatRuns)
    .where(and(
      eq(heartbeatRuns.status, "running"),
      replacedRunIds.length > 0 ? notInArray(heartbeatRuns.id, replacedRunIds) : undefined,
    ));
  const count = Number(running?.count ?? 0);
  // fork 31erGER: non-parallelizable task runs run alone — any active run holds them.
  if (options.parallelizable === false) {
    if (count > 0) throw new InstanceRunSlotsFull(count, 0);
    return;
  }
  if (count >= effectiveLimit) throw new InstanceRunSlotsFull(count, effectiveLimit);
}
