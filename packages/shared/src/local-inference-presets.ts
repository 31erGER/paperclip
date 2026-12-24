/**
 * Presets and URL helpers for local OpenAI-compatible inference endpoints
 * (fork 31erGER, local harness).
 *
 * Keeps endpoint defaults (LM Studio, InfVR, llama.cpp, Ollama, Custom),
 * connection naming, and loopback URL/port normalization in one shared module
 * used by both the server discovery service and the board setup UI.
 */
export const LOCAL_INFERENCE_PRESET_IDS = [
  "lmstudio",
  "infvr",
  "llamacpp",
  "ollama",
  "custom",
] as const;

export type LocalInferencePresetId = (typeof LOCAL_INFERENCE_PRESET_IDS)[number];

export interface LocalInferencePreset {
  id: LocalInferencePresetId;
  name: string;
  shortLabel: string;
  description: string;
  defaultBaseUrl: string;
  defaultPort: number;
  defaultPath: string;
  defaultProtocol: "chat";
  defaultAuth: "none" | "bearer";
  startHint: string;
}

export const LOCAL_INFERENCE_PRESETS: readonly LocalInferencePreset[] = [
  {
    id: "lmstudio",
    name: "LM Studio",
    shortLabel: "localhost:1234",
    description: "LM Studio desktop or CLI local server",
    defaultBaseUrl: "http://localhost:1234/v1",
    defaultPort: 1234,
    defaultPath: "/v1",
    defaultProtocol: "chat",
    defaultAuth: "none",
    startHint: 'Start LM Studio server (for example "lms server start") and load a tool-capable model.',
  },
  {
    id: "infvr",
    name: "InfVR",
    shortLabel: "127.0.0.1:8788",
    description: "InfVR local OpenAI-compatible inference wrapper",
    defaultBaseUrl: "http://127.0.0.1:8788/v1",
    defaultPort: 8788,
    defaultPath: "/v1",
    defaultProtocol: "chat",
    defaultAuth: "none",
    startHint: "Start InfVR on http://127.0.0.1:8788/v1 and make sure a model is available.",
  },
  {
    id: "llamacpp",
    name: "llama.cpp",
    shortLabel: "localhost:8080",
    description: "llama-server OpenAI-compatible HTTP endpoint",
    defaultBaseUrl: "http://localhost:8080/v1",
    defaultPort: 8080,
    defaultPath: "/v1",
    defaultProtocol: "chat",
    defaultAuth: "none",
    startHint: 'Start llama-server (for example "llama-server -m model.gguf --port 8080").',
  },
  {
    id: "ollama",
    name: "Ollama",
    shortLabel: "localhost:11434",
    description: "Ollama local OpenAI-compatible API",
    defaultBaseUrl: "http://localhost:11434/v1",
    defaultPort: 11434,
    defaultPath: "/v1",
    defaultProtocol: "chat",
    defaultAuth: "none",
    startHint: 'Start Ollama ("ollama serve") and pull a tool-capable model.',
  },
  {
    id: "custom",
    name: "Custom local",
    shortLabel: "Custom port",
    description: "Any loopback OpenAI- or Anthropic-compatible server",
    defaultBaseUrl: "http://127.0.0.1:8000/v1",
    defaultPort: 8000,
    defaultPath: "/v1",
    defaultProtocol: "chat",
    defaultAuth: "none",
    startHint: "Start your local model server on localhost or 127.0.0.1.",
  },
] as const;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function isLocalInferencePresetId(value: unknown): value is LocalInferencePresetId {
  return typeof value === "string" && (LOCAL_INFERENCE_PRESET_IDS as readonly string[]).includes(value);
}

export function findLocalInferencePreset(id: LocalInferencePresetId): LocalInferencePreset {
  return LOCAL_INFERENCE_PRESETS.find((preset) => preset.id === id) ?? LOCAL_INFERENCE_PRESETS[0]!;
}

/** Infer the closest local preset from a base URL's port (falls back to "custom"). */
export function inferLocalInferencePresetFromUrl(baseUrl: string | null | undefined): LocalInferencePreset {
  const custom = findLocalInferencePreset("custom");
  if (!baseUrl) return custom;
  const port = readLocalUrlPort(baseUrl);
  if (!port) return custom;
  const numeric = Number(port);
  return LOCAL_INFERENCE_PRESETS.find((preset) => preset.id !== "custom" && preset.defaultPort === numeric) ?? custom;
}

/** Format a local endpoint URL as compact `host:port` (e.g. `127.0.0.1:8788`). */
export function formatLocalEndpointHostPort(baseUrl: string | null | undefined): string | null {
  if (!baseUrl?.trim()) return null;
  try {
    const parsed = new URL(baseUrl.trim());
    return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
  } catch {
    return null;
  }
}

/** Produce a clear, distinct default connection name for a local endpoint. */
export function defaultLocalConnectionName(
  presetId: LocalInferencePresetId,
  baseUrl?: string | null,
): string {
  if (presetId !== "custom") {
    return findLocalInferencePreset(presetId).name;
  }
  const hostPort = formatLocalEndpointHostPort(baseUrl);
  return hostPort ? `Local (${hostPort})` : "Local endpoint";
}

/**
 * Normalize user-entered loopback URLs (e.g. `127.0.0.1:8788/v1` or `8788` ->
 * `http://127.0.0.1:8788/v1`). Non-loopback or arbitrary strings are returned
 * trimmed so schema validation still reports clear errors.
 */
export function normalizeLocalEndpointInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^\d{1,5}$/.test(trimmed)) {
    const port = Number(trimmed);
    if (port >= 1 && port <= 65535) {
      return `http://127.0.0.1:${port}/v1`;
    }
    return trimmed;
  }
  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(candidate)) {
    const hostMatch = /^(localhost|127\.0\.0\.1|\[::1\])(?::(\d+))?(\/.*)?$/i.exec(candidate);
    if (hostMatch) {
      candidate = `http://${candidate}`;
    } else {
      return trimmed;
    }
  }
  try {
    const parsed = new URL(candidate);
    if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
      return trimmed;
    }
    return candidate.replace(/\/+$/, "");
  } catch {
    return trimmed;
  }
}

/** Read the explicit port from a local endpoint URL, or empty string if invalid/absent. */
export function readLocalUrlPort(baseUrl: string): string {
  try {
    const parsed = new URL(normalizeLocalEndpointInput(baseUrl));
    return parsed.port;
  } catch {
    return "";
  }
}

/** Update only the port of a valid local endpoint URL while keeping host and path intact. */
export function updateLocalUrlPort(baseUrl: string, rawPort: string): string {
  const digits = rawPort.replace(/[^\d]/g, "");
  if (!digits) return baseUrl;
  const port = Number(digits);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return baseUrl;
  try {
    const normalized = normalizeLocalEndpointInput(baseUrl) || "http://127.0.0.1:8000/v1";
    const parsed = new URL(normalized);
    parsed.port = String(port);
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return `http://127.0.0.1:${port}/v1`;
  }
}
