// fork 31erGER: tests for live Pi RPC steering & post-tool-call pause gate lifecycle.
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import {
  canSteerPiRun,
  createPiRpcSession,
  isPiRpcPauseAfterToolCallEnabled,
  isPiRunPausedAtGate,
  listPausedPiRunIds,
  piRpcSteeringEnabled,
  setPiRpcPauseAfterToolCall,
  steerPiRun,
} from "./live-steering.js";
import {
  PI_PAUSE_GATE_TITLE,
  piPauseGateExtensionSource,
} from "./pause-extension.js";

describe("Pi RPC live steering", () => {
  afterEach(() => {
    setPiRpcPauseAfterToolCall(false);
  });

  it("sends initial prompt, delivers mid-turn steer commands, and closes stdin on agent_settled", async () => {
    const runId = "pi-rpc-test-1";
    const stdin = new PassThrough();
    const written: string[] = [];
    let ended = false;
    stdin.on("data", (chunk) => written.push(chunk.toString("utf8")));
    stdin.on("end", () => {
      ended = true;
    });

    const session = createPiRpcSession(runId, "Initial task prompt", {
      agentEndFallbackMs: 50,
    });
    expect(canSteerPiRun(runId)).toBe(false);

    session.attachStdin(stdin);
    expect(canSteerPiRun(runId)).toBe(true);

    const firstCmd = JSON.parse(written.join("").trim());
    expect(firstCmd).toEqual({
      id: "prompt-1",
      type: "prompt",
      message: "Initial task prompt",
    });

    session.onStdoutLine(
      JSON.stringify({ id: "prompt-1", type: "response", command: "prompt", success: true, data: { disposition: "started" } }),
    );
    session.onStdoutLine(JSON.stringify({ type: "agent_start" }));

    // Deliver a live steer command while Pi is mid-turn — resolves immediately
    // without blocking on a stdout round-trip.
    const steerResult = await steerPiRun(runId, "[Steering from CEO]: Switch to PostgreSQL.");
    expect(steerResult).toEqual({ ok: true, disposition: "queued" });
    const lines = written.join("").trim().split("\n");
    const steerCmd = JSON.parse(lines[1]!);
    expect(steerCmd).toMatchObject({
      type: "steer",
      message: "[Steering from CEO]: Switch to PostgreSQL.",
    });
    expect(ended).toBe(false);

    // Blocking extension UI dialogs are auto-cancelled so headless runs never hang.
    session.onStdoutLine(
      JSON.stringify({ type: "extension_ui_request", id: "dlg-1", method: "confirm", title: "Proceed?" }),
    );
    const afterDlg = written.join("").trim().split("\n");
    expect(JSON.parse(afterDlg[2]!)).toEqual({
      type: "extension_ui_response",
      id: "dlg-1",
      cancelled: true,
    });

    // Orderly close once Pi emits agent_settled.
    session.onStdoutLine(JSON.stringify({ type: "agent_end", messages: [] }));
    session.onStdoutLine(JSON.stringify({ type: "agent_settled" }));
    expect(canSteerPiRun(runId)).toBe(false);
    expect(stdin.writableEnded).toBe(true);

    session.dispose();
  });

  it("respects PAPERCLIP_PI_RPC_STEERING=0 opt-out", () => {
    expect(piRpcSteeringEnabled({})).toBe(true);
    expect(piRpcSteeringEnabled({ PAPERCLIP_PI_RPC_STEERING: "0" })).toBe(false);
    expect(piRpcSteeringEnabled({ PAPERCLIP_PI_RPC_STEERING: "false" })).toBe(false);
  });

  it("immediately confirms pause-gate requests when running normally, holds them when paused after tool call, and resumes on release", () => {
    const runId = "pi-rpc-pause-1";
    const stdin = new PassThrough();
    const written: string[] = [];
    stdin.on("data", (chunk) => written.push(chunk.toString("utf8")));

    const session = createPiRpcSession(runId, "Work on issue", { agentEndFallbackMs: 50 });
    session.attachStdin(stdin);

    // Normal mode: pause gate is answered immediately with confirmed: true.
    expect(isPiRpcPauseAfterToolCallEnabled()).toBe(false);
    session.onStdoutLine(
      JSON.stringify({
        type: "extension_ui_request",
        id: "gate-1",
        method: "confirm",
        title: PI_PAUSE_GATE_TITLE,
        message: "after_tool_call",
      }),
    );
    const linesNormal = written.join("").trim().split("\n");
    expect(JSON.parse(linesNormal[1]!)).toEqual({
      type: "extension_ui_response",
      id: "gate-1",
      confirmed: true,
    });
    expect(isPiRunPausedAtGate(runId)).toBe(false);
    expect(listPausedPiRunIds()).toEqual([]);

    // Enable post-tool-call pause: next gate is held until resumed.
    setPiRpcPauseAfterToolCall(true);
    session.onStdoutLine(
      JSON.stringify({
        type: "extension_ui_request",
        id: "gate-2",
        method: "confirm",
        title: PI_PAUSE_GATE_TITLE,
        message: "after_tool_call",
      }),
    );
    const linesWhilePaused = written.join("").trim().split("\n");
    expect(linesWhilePaused).toHaveLength(2);
    expect(isPiRunPausedAtGate(runId)).toBe(true);
    expect(session.pausedBoundary).toBe("after_tool_call");
    expect(listPausedPiRunIds()).toEqual([runId]);
    expect(canSteerPiRun(runId)).toBe(false);

    // Pressing Play releases the held pause gate immediately.
    setPiRpcPauseAfterToolCall(false);
    const linesAfterResume = written.join("").trim().split("\n");
    expect(linesAfterResume).toHaveLength(3);
    expect(JSON.parse(linesAfterResume[2]!)).toEqual({
      type: "extension_ui_response",
      id: "gate-2",
      confirmed: true,
    });
    expect(isPiRunPausedAtGate(runId)).toBe(false);
    expect(listPausedPiRunIds()).toEqual([]);
    expect(canSteerPiRun(runId)).toBe(true);

    session.dispose();
  });

  it("unblocks a held pause gate with confirmed: false when aborted", () => {
    const runId = "pi-rpc-pause-abort";
    const stdin = new PassThrough();
    const written: string[] = [];
    stdin.on("data", (chunk) => written.push(chunk.toString("utf8")));

    const session = createPiRpcSession(runId, "Work on issue");
    session.attachStdin(stdin);
    setPiRpcPauseAfterToolCall(true);
    session.onStdoutLine(
      JSON.stringify({
        type: "extension_ui_request",
        id: "gate-abort",
        method: "confirm",
        title: PI_PAUSE_GATE_TITLE,
        message: "after_tool_call",
      }),
    );
    expect(isPiRunPausedAtGate(runId)).toBe(true);

    session.abort();
    const records = written
      .join("")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(records[1]).toEqual({
      type: "extension_ui_response",
      id: "gate-abort",
      confirmed: false,
    });
    expect(records[2]).toMatchObject({ type: "abort" });
    expect(isPiRunPausedAtGate(runId)).toBe(false);
    expect(stdin.writableEnded).toBe(true);
  });

  it("builds a pause-gate Pi extension hooking tool_result, tool_call, and context", () => {
    const src = piPauseGateExtensionSource();
    expect(src).toContain(PI_PAUSE_GATE_TITLE);
    expect(src).toContain('pi.on("tool_result"');
    expect(src).toContain('pi.on("tool_call"');
    expect(src).toContain('pi.on("context"');
  });
});
