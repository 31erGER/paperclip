// fork 31erGER: Pi RPC pause-gate extension.
// Hooks into Pi's tool_result, tool_call, and context lifecycle events so that
// when Paperclip's Run Queue is paused in "after_tool_call" mode, the agent
// cleanly finishes its currently running tool call and waits at the boundary
// before calling the next tool or LLM turn — with zero polling or wasted GPU.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const PI_PAUSE_GATE_TITLE = "paperclip.pause_gate";

export function piPauseGateExtensionSource(): string {
  return `const GATE_TITLE = ${JSON.stringify(PI_PAUSE_GATE_TITLE)};
export default function paperclipPauseGate(pi) {
  async function waitIfPaused(boundary, ctx) {
    if (!ctx || !ctx.hasUI || !ctx.ui || typeof ctx.ui.confirm !== "function") {
      return;
    }
    try {
      await ctx.ui.confirm(GATE_TITLE, boundary);
    } catch {
      // Never fail a tool or turn if the RPC UI bridge closes during shutdown.
    }
  }
  pi.on("tool_result", async (_event, ctx) => {
    await waitIfPaused("after_tool_call", ctx);
  });
  pi.on("tool_call", async (_event, ctx) => {
    await waitIfPaused("before_tool_call", ctx);
  });
  pi.on("context", async (_event, ctx) => {
    await waitIfPaused("before_llm_call", ctx);
  });
}
`;
}

export async function preparePiPauseGateExtension() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "paperclip-pi-pause-gate-"));
  const extensionPath = path.join(directory, "pause-gate.mjs");
  try {
    await fs.writeFile(extensionPath, piPauseGateExtensionSource(), "utf8");
  } catch (error) {
    await fs.rm(directory, { recursive: true, force: true });
    throw error;
  }
  return {
    directory,
    extensionPath,
    cleanup: () => fs.rm(directory, { recursive: true, force: true }),
  };
}
