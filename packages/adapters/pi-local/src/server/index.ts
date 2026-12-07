import { normalizeAdapterExecutionTargetSessionIdentity } from "@paperclipai/adapter-utils/execution-target";
import type { AdapterSessionCodec } from "@paperclipai/adapter-utils";

function readNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export const sessionCodec: AdapterSessionCodec = {
  deserialize(raw: unknown) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    const sessionId =
      readNonEmptyString(record.sessionId) ??
      readNonEmptyString(record.session_id) ??
      readNonEmptyString(record.session);
    if (!sessionId) return null;
    const cwd =
      readNonEmptyString(record.cwd) ??
      readNonEmptyString(record.workdir) ??
      readNonEmptyString(record.folder);
    const remoteExecution = normalizeAdapterExecutionTargetSessionIdentity(record.remoteExecution);
    return {
      sessionId,
      ...(remoteExecution ? { remoteExecution } : {}),
      ...(cwd ? { cwd } : {}),
    };
  },
  serialize(params: Record<string, unknown> | null) {
    if (!params) return null;
    const sessionId =
      readNonEmptyString(params.sessionId) ??
      readNonEmptyString(params.session_id) ??
      readNonEmptyString(params.session);
    if (!sessionId) return null;
    const cwd =
      readNonEmptyString(params.cwd) ??
      readNonEmptyString(params.workdir) ??
      readNonEmptyString(params.folder);
    const remoteExecution = normalizeAdapterExecutionTargetSessionIdentity(params.remoteExecution);
    return {
      sessionId,
      ...(remoteExecution ? { remoteExecution } : {}),
      ...(cwd ? { cwd } : {}),
    };
  },
  getDisplayId(params: Record<string, unknown> | null) {
    if (!params) return null;
    return (
      readNonEmptyString(params.sessionId) ??
      readNonEmptyString(params.session_id) ??
      readNonEmptyString(params.session)
    );
  },
};

export { execute } from "./execute.js";
export { listPiSkills, syncPiSkills } from "./skills.js";
export { testEnvironment } from "./test.js";
export {
  listPiModels,
  discoverPiModels,
  discoverPiModelsCached,
  ensurePiModelConfiguredAndAvailable,
  resetPiModelsCacheForTests,
} from "./models.js";
export { parsePiJsonl, isPiUnknownSessionError } from "./parse.js";
// fork 31erGER: live RPC steering & post-tool-call pause gate for local Pi runs.
export {
  canSteerPiRun,
  createPiRpcSession,
  steerPiRun,
  abortPiRun,
  piRpcSteeringEnabled,
  setPiRpcPauseAfterToolCall,
  isPiRpcPauseAfterToolCallEnabled,
  listPausedPiRunIds,
  isPiRunPausedAtGate,
  type PiSteerResult,
} from "./live-steering.js";
export {
  PI_PAUSE_GATE_TITLE,
  piPauseGateExtensionSource,
  preparePiPauseGateExtension,
} from "./pause-extension.js";
