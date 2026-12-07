// fork 31erGER: tests for instance-wide Run Queue pause coordinator.
import { afterEach, describe, expect, it } from "vitest";
import { isPiRpcPauseAfterToolCallEnabled } from "@paperclipai/adapter-pi-local/server";
import {
  applyRunQueuePauseModeToRuntime,
  computeRunQueuePauseStatus,
  DEFAULT_RUN_QUEUE_PAUSE_MODE,
  parseRunQueuePauseSettings,
  resetRunQueuePauseStateForTests,
} from "./run-queue-pause.js";

describe("run-queue-pause coordinator", () => {
  afterEach(() => {
    resetRunQueuePauseStateForTests();
  });

  it("defaults to unpaused with after_tool_call preferred mode", () => {
    expect(parseRunQueuePauseSettings(undefined)).toEqual({
      paused: false,
      mode: DEFAULT_RUN_QUEUE_PAUSE_MODE,
    });
    expect(parseRunQueuePauseSettings({ runQueuePaused: true, runQueuePauseMode: "after_task" })).toEqual({
      paused: true,
      mode: "after_task",
    });
    expect(parseRunQueuePauseSettings({ runQueuePaused: true, runQueuePauseMode: "invalid" })).toEqual({
      paused: true,
      mode: "after_tool_call",
    });
  });

  it("computes running, pausing, and paused states accurately", () => {
    expect(
      computeRunQueuePauseStatus({
        paused: false,
        mode: "after_tool_call",
        requestedAt: null,
        activeRunIds: ["run-1"],
        pausedPiRunIds: [],
      }),
    ).toMatchObject({
      state: "running",
      paused: false,
      activeRunCount: 1,
      waitingRunCount: 1,
      pausedRunIds: [],
    });

    // Paused in after_tool_call mode while a tool call is still executing -> pausing
    expect(
      computeRunQueuePauseStatus({
        paused: true,
        mode: "after_tool_call",
        requestedAt: "2026-01-01T00:00:00Z",
        activeRunIds: ["run-1"],
        pausedPiRunIds: [],
      }),
    ).toMatchObject({
      state: "pausing",
      paused: true,
      activeRunCount: 1,
      waitingRunCount: 1,
      pausedRunIds: [],
    });

    // Once active Pi run reaches the post-tool-call pause barrier -> paused
    expect(
      computeRunQueuePauseStatus({
        paused: true,
        mode: "after_tool_call",
        requestedAt: "2026-01-01T00:00:00Z",
        activeRunIds: ["run-1"],
        pausedPiRunIds: ["run-1", "stale-run"],
      }),
    ).toMatchObject({
      state: "paused",
      paused: true,
      activeRunCount: 1,
      waitingRunCount: 0,
      pausedRunIds: ["run-1"],
    });

    // Paused with 0 active runs -> immediately paused
    expect(
      computeRunQueuePauseStatus({
        paused: true,
        mode: "after_task",
        requestedAt: "2026-01-01T00:00:00Z",
        activeRunIds: [],
        pausedPiRunIds: [],
      }),
    ).toMatchObject({
      state: "paused",
      paused: true,
      activeRunCount: 0,
      waitingRunCount: 0,
      pausedRunIds: [],
    });
  });

  it("arms the Pi RPC pause gate only when paused in after_tool_call mode", () => {
    applyRunQueuePauseModeToRuntime(true, "after_tool_call");
    expect(isPiRpcPauseAfterToolCallEnabled()).toBe(true);

    applyRunQueuePauseModeToRuntime(true, "after_task");
    expect(isPiRpcPauseAfterToolCallEnabled()).toBe(false);

    applyRunQueuePauseModeToRuntime(true, "after_tool_call");
    expect(isPiRpcPauseAfterToolCallEnabled()).toBe(true);

    applyRunQueuePauseModeToRuntime(false, "after_tool_call");
    expect(isPiRpcPauseAfterToolCallEnabled()).toBe(false);
  });
});
