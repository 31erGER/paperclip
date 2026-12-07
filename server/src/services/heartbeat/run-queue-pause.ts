// fork 31erGER: instance-wide Run Queue pause coordinator.
// Supports two pause modes across all companies:
//   - "after_tool_call" (preferred): active local Pi RPC runs finish their current
//     tool call and then pause at the Pi RPC pause gate before the next tool/LLM step;
//     queued runs and new messages are also held until Play is pressed.
//   - "after_task": active runs finish their current task normally; queued runs and
//     next messages are held until Play is pressed.
import { eq } from "drizzle-orm";
import { heartbeatRuns, instanceSettings, type Db } from "@paperclipai/db";
import {
  listPausedPiRunIds,
  setPiRpcPauseAfterToolCall,
} from "@paperclipai/adapter-pi-local/server";
import type {
  RunQueueExecutionState,
  RunQueuePauseMode,
  RunQueuePauseStatus,
} from "@paperclipai/shared";

export const DEFAULT_RUN_QUEUE_PAUSE_MODE: RunQueuePauseMode = "after_tool_call";

let pauseRequestedAt: string | null = null;

export function parseRunQueuePauseSettings(general: unknown): {
  paused: boolean;
  mode: RunQueuePauseMode;
} {
  const record =
    general && typeof general === "object" && !Array.isArray(general)
      ? (general as Record<string, unknown>)
      : {};
  const paused = record.runQueuePaused === true;
  const rawMode = record.runQueuePauseMode;
  const mode: RunQueuePauseMode =
    rawMode === "after_task" || rawMode === "after_tool_call"
      ? rawMode
      : DEFAULT_RUN_QUEUE_PAUSE_MODE;
  return { paused, mode };
}

export async function readRunQueuePauseSettings(
  db: Pick<Db, "select">,
): Promise<{ paused: boolean; mode: RunQueuePauseMode }> {
  const [row] = await db
    .select({ general: instanceSettings.general })
    .from(instanceSettings)
    .where(eq(instanceSettings.singletonKey, "default"))
    .limit(1);
  return parseRunQueuePauseSettings(row?.general);
}

export function applyRunQueuePauseModeToRuntime(
  paused: boolean,
  mode: RunQueuePauseMode,
  nowIso: string = new Date().toISOString(),
): void {
  if (paused) {
    if (!pauseRequestedAt) {
      pauseRequestedAt = nowIso;
    }
  } else {
    pauseRequestedAt = null;
  }
  setPiRpcPauseAfterToolCall(paused && mode === "after_tool_call");
}

export function computeRunQueuePauseStatus(input: {
  paused: boolean;
  mode: RunQueuePauseMode;
  requestedAt: string | null;
  activeRunIds: readonly string[];
  pausedPiRunIds: readonly string[];
}): RunQueuePauseStatus {
  const activeSet = new Set(input.activeRunIds);
  const pausedRunIds = input.pausedPiRunIds.filter((id) => activeSet.has(id));
  const activeRunCount = activeSet.size;
  const waitingRunCount = Math.max(0, activeRunCount - pausedRunIds.length);

  let state: RunQueueExecutionState;
  if (!input.paused) {
    state = "running";
  } else if (waitingRunCount > 0) {
    state = "pausing";
  } else {
    state = "paused";
  }

  return {
    state,
    paused: input.paused,
    mode: input.mode,
    requestedAt: input.paused ? input.requestedAt : null,
    activeRunCount,
    pausedRunIds,
    waitingRunCount,
  };
}

export async function getRunQueuePauseStatus(
  db: Pick<Db, "select">,
): Promise<RunQueuePauseStatus> {
  const { paused, mode } = await readRunQueuePauseSettings(db);
  applyRunQueuePauseModeToRuntime(paused, mode);
  const runningRows = await db
    .select({ id: heartbeatRuns.id })
    .from(heartbeatRuns)
    .where(eq(heartbeatRuns.status, "running"));
  const activeRunIds = runningRows.map((row) => row.id);
  const pausedPiRunIds = listPausedPiRunIds();

  return computeRunQueuePauseStatus({
    paused,
    mode,
    requestedAt: pauseRequestedAt,
    activeRunIds,
    pausedPiRunIds,
  });
}

export function resetRunQueuePauseStateForTests(): void {
  pauseRequestedAt = null;
  setPiRpcPauseAfterToolCall(false);
}
