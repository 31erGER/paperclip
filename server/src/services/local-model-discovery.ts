import {
  aiProviderRoutingSchema,
  inferLocalInferencePresetFromUrl,
  type DiscoveredLocalModel,
  type LocalModelDiscoveryRequest,
  type LocalModelDiscoveryResult,
} from "@paperclipai/shared";
import { unprocessable } from "../errors.js";

/**
 * List the models of a local OpenAI-compatible server (fork 31erGER).
 *
 * - `GET <baseUrl>/models` is the OpenAI format; LM Studio, InfVR, llama.cpp
 *   and Ollama all answer it.
 * - If `<baseUrl>/models` answers 404 or non-JSON and `<baseUrl>` does not end
 *   in `/v1`, we also try `<baseUrl>/v1/models` and return `suggestedBaseUrl`
 *   so the UI can fix a missing `/v1` suffix in one click.
 * - LM Studio also answers `GET <origin>/api/v0/models` with the model type
 *   and load state. When available, embedding models are left out and loaded
 *   models are listed first.
 *
 * Only loopback URLs pass (same rule as saved `local` connections), redirects
 * are refused, and only model IDs are returned, never the raw response.
 */
const REQUEST_TIMEOUT_MS = 5_000;
const MAX_MODELS = 500;
const MAX_MODEL_ID_LENGTH = 256;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function normalizeBaseUrl(raw: string): string {
  let hostname: string | null = null;
  try {
    hostname = new URL(raw.trim()).hostname;
  } catch {
    throw unprocessable("Enter a local server URL such as http://localhost:1234/v1 or http://127.0.0.1:8788/v1.");
  }
  if (!LOOPBACK_HOSTS.has(hostname)) {
    throw unprocessable("A local model server must use localhost or 127.0.0.1: it runs on the same machine as Paperclip.");
  }
  const routing = aiProviderRoutingSchema.safeParse({
    kind: "local", protocol: "chat", auth: "none", baseUrl: raw.trim(), models: [],
  });
  if (!routing.success) {
    throw unprocessable(routing.error.issues[0]?.message ?? "Enter a local server URL such as http://localhost:1234/v1 or http://127.0.0.1:8788/v1.");
  }
  return raw.trim().replace(/\/+$/, "");
}

async function getJson(fetchImpl: FetchLike, url: string, apiKey: string | undefined): Promise<unknown> {
  const response = await fetchImpl(url, {
    method: "GET",
    redirect: "error",
    headers: { Accept: "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function readModelIds(body: unknown): string[] {
  const data = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  const ids: string[] = [];
  for (const entry of data) {
    const id = (entry as { id?: unknown } | null)?.id;
    if (typeof id === "string" && id.trim() && id.length <= MAX_MODEL_ID_LENGTH && !ids.includes(id)) ids.push(id);
    if (ids.length >= MAX_MODELS) break;
  }
  return ids;
}

function readLmStudioDetails(body: unknown): Map<string, { type?: string; loaded?: boolean }> | null {
  const data = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return null;
  const details = new Map<string, { type?: string; loaded?: boolean }>();
  for (const entry of data) {
    const record = entry as { id?: unknown; type?: unknown; state?: unknown } | null;
    if (typeof record?.id !== "string") continue;
    details.set(record.id, {
      ...(typeof record.type === "string" ? { type: record.type } : {}),
      ...(typeof record.state === "string" ? { loaded: record.state === "loaded" } : {}),
    });
  }
  return details;
}

function unreachableServerMessage(baseUrl: string): string {
  const preset = inferLocalInferencePresetFromUrl(baseUrl);
  if (preset.id !== "custom") {
    return `Could not reach a model server at ${baseUrl} (${preset.name}). ${preset.startHint}`;
  }
  return `Could not reach a model server at ${baseUrl}. Start it first (for example LM Studio on :1234, InfVR on :8788, or llama-server on :8080).`;
}

export async function discoverLocalModels(
  input: LocalModelDiscoveryRequest,
  fetchImpl: FetchLike = fetch,
): Promise<LocalModelDiscoveryResult> {
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  const apiKey = input.apiKey?.trim() || undefined;

  let ids: string[];
  let suggestedBaseUrl: string | undefined;
  try {
    ids = readModelIds(await getJson(fetchImpl, `${baseUrl}/models`, apiKey));
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 401 || status === 403) {
      throw unprocessable(`The model server at ${baseUrl} requires authentication. Enter its API key.`);
    }
    const missingV1Candidate = (status === 404 || error instanceof SyntaxError) && !/\/v1$/i.test(baseUrl)
      ? `${baseUrl}/v1`
      : null;
    if (missingV1Candidate) {
      try {
        ids = readModelIds(await getJson(fetchImpl, `${missingV1Candidate}/models`, apiKey));
        suggestedBaseUrl = missingV1Candidate;
      } catch {
        if (status) throw unprocessable(`The model server at ${baseUrl} answered HTTP ${status} for /models. Check the URL (it usually ends in /v1).`);
        throw unprocessable(`The model server at ${baseUrl} did not return a model list. Check the URL (it usually ends in /v1).`);
      }
    } else {
      if (status) throw unprocessable(`The model server at ${baseUrl} answered HTTP ${status} for /models. Check the URL (it usually ends in /v1).`);
      if (error instanceof SyntaxError) throw unprocessable(`The model server at ${baseUrl} did not return a model list. Check the URL (it usually ends in /v1).`);
      throw unprocessable(unreachableServerMessage(baseUrl));
    }
  }

  // Best effort: LM Studio's own API adds type and load state.
  let details: Map<string, { type?: string; loaded?: boolean }> | null = null;
  try {
    details = readLmStudioDetails(await getJson(fetchImpl, `${new URL(suggestedBaseUrl ?? baseUrl).origin}/api/v0/models`, apiKey));
  } catch {
    details = null;
  }

  let models: DiscoveredLocalModel[] = ids.map((id) => ({ id, ...(details?.get(id) ?? {}) }));
  if (details) models = models.filter((model) => model.type !== "embeddings");
  models.sort((left, right) => Number(Boolean(right.loaded)) - Number(Boolean(left.loaded)) || left.id.localeCompare(right.id));
  return {
    baseUrl,
    ...(suggestedBaseUrl ? { suggestedBaseUrl } : {}),
    source: details ? "lmstudio" : "openai",
    models,
  };
}
