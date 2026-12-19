import { readProviderSetting } from "@paperclipai/adapter-utils/provider-setting";
import { isOpenRouterUrl, openRouterAttributionHeaders } from "@paperclipai/adapter-utils/openrouter-attribution";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { hostPiConfigLinkEnabled, linkHostPiAgentConfig, resolveHostPiAgentDir } from "./host-agent-config.js";

const OPENAI_COMPAT_REASONING_APIS = new Set([
  "openai-completions",
  "openai-responses",
  "openai-codex-responses",
]);

// fork 31erGER: default Pi thinking-level mapping for custom OpenAI-compatible
// providers (e.g. LM Studio, llama.cpp) when an explicit thinking effort is set.
// Without `reasoning: true` and `thinkingLevelMap`, Pi 1.x defaults `reasoning`
// to false (dropping `--thinking` entirely), clamps `xhigh`/`max` down to `high`,
// and omits `reasoning_effort: "none"` when `off` is chosen.
export const DEFAULT_PI_THINKING_LEVEL_MAP: Readonly<Record<string, string>> = {
  off: "none",
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "xhigh",
};

export function resolvePiThinkingLevel(config: Record<string, unknown>): string {
  for (const key of ["thinking", "piThinkingLevel", "effort", "thinkingEffort", "reasoningEffort"]) {
    const value = config[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return "";
}

function enrichProviderModelsForThinking(
  providers: Record<string, unknown>,
  thinking: string,
  targetModelId?: string | null,
): string[] {
  const normalizedThinking = thinking.trim();
  if (!normalizedThinking) return [];
  const normalizedModelId = targetModelId?.trim() || null;
  const enrichedIds: string[] = [];

  for (const provider of Object.values(providers)) {
    if (!isPlainObject(provider)) continue;
    const providerApi = typeof provider.api === "string" ? provider.api.trim() : "";
    if (!Array.isArray(provider.models)) continue;
    for (const model of provider.models) {
      if (!isPlainObject(model)) continue;
      const id = typeof model.id === "string" ? model.id.trim() : "";
      if (!id) continue;
      if (normalizedModelId && id !== normalizedModelId) continue;
      const effectiveApi = typeof model.api === "string" && model.api.trim() ? model.api.trim() : providerApi;
      if (!OPENAI_COMPAT_REASONING_APIS.has(effectiveApi)) continue;
      // Respect explicit opt-out from provider configuration.
      if (model.reasoning === false) continue;

      let changed = false;
      if (model.reasoning === undefined) {
        model.reasoning = true;
        changed = true;
      }
      if (effectiveApi === "openai-completions") {
        const existingCompat = isPlainObject(model.compat) ? model.compat : {};
        if (typeof existingCompat.supportsReasoningEffort !== "boolean") {
          model.compat = { ...existingCompat, supportsReasoningEffort: true };
          changed = true;
        }
      }
      const existingMap = isPlainObject(model.thinkingLevelMap) ? model.thinkingLevelMap : {};
      const mergedMap: Record<string, unknown> = { ...DEFAULT_PI_THINKING_LEVEL_MAP };
      for (const [level, mapped] of Object.entries(existingMap)) {
        mergedMap[level] = mapped;
      }
      if (
        !isPlainObject(model.thinkingLevelMap) ||
        Object.keys(mergedMap).some((key) => !Object.prototype.hasOwnProperty.call(existingMap, key))
      ) {
        model.thinkingLevelMap = mergedMap;
        changed = true;
      }
      if (changed) {
        enrichedIds.push(id);
      }
    }
  }
  return enrichedIds;
}

type PreparedPiRuntimeConfig = {
  env: Record<string, string>;
  notes: string[];
  /** The managed agent-config dir, or null when no provider config was written. */
  agentConfigDir: string | null;
  cleanup: () => Promise<void>;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Recursively replace {env:VAR} placeholders with the resolved value. Used to bake
// gateway provider secrets (e.g. an LLM-gateway virtual key) into models.json
// SERVER-SIDE, where the value is reliably present. Pi resolves a provider apiKey
// by trying it as an env var name first, then as a literal -- but the (possibly
// sandboxed) run process env plumbing is not guaranteed to carry the key, so we
// resolve it here. Unresolvable placeholders are left intact; an env var set to
// an empty string counts as unresolvable (the placeholder stays for Pi to try).
function expandEnvPlaceholders<T>(value: T, resolve: (name: string) => string | undefined): T {
  if (typeof value === "string") {
    return value.replace(/\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name: string) => {
      const resolved = resolve(name);
      return resolved !== undefined && resolved.length > 0 ? resolved : match;
    }) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => expandEnvPlaceholders(entry, resolve)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = expandEnvPlaceholders(entry, resolve);
    }
    return out as unknown as T;
  }
  return value;
}

type ParsedProviderConfig = {
  providers: Record<string, unknown> | null;
  warning: string | null;
};

function parseProviderConfig(
  raw: unknown,
  resolveEnv: (name: string) => string | undefined,
): ParsedProviderConfig {
  // Unset/empty (or an empty JSON object) is the normal "feature off" case: no warning.
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return { providers: null, warning: null };
  }
  // A SET but unusable value is a misconfiguration; surface it so the run does
  // not proceed silently unconfigured and fail later with an opaque
  // model-not-found error pointing nowhere near the env var.
  try {
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) {
      return {
        providers: null,
        warning: "PAPERCLIP_PI_PROVIDERS is set but is not a JSON object; custom providers ignored.",
      };
    }
    // Only keep provider entries that are themselves objects; surface the ones
    // we drop so a malformed entry is just as diagnosable as malformed JSON.
    const providers: Record<string, unknown> = {};
    const skipped: string[] = [];
    for (const [key, value] of Object.entries(parsed)) {
      if (isPlainObject(value)) providers[key] = expandEnvPlaceholders(value, resolveEnv);
      else skipped.push(key);
    }
    return {
      providers: Object.keys(providers).length > 0 ? providers : null,
      warning: skipped.length > 0
        ? `PAPERCLIP_PI_PROVIDERS: skipped provider(s) with non-object values: ${skipped.join(", ")}.`
        : null,
    };
  } catch {
    return {
      providers: null,
      warning: "PAPERCLIP_PI_PROVIDERS contains invalid JSON; custom providers ignored.",
    };
  }
}

// Materialize custom Pi providers supplied via PAPERCLIP_PI_PROVIDERS (a JSON
// object in Pi's models.json "providers" shape) into a managed agent-config dir.
//
// Pi has no base-url CLI flag or env var: the only mechanism for pointing it at a
// custom/OpenAI- or Anthropic-compatible endpoint is a models.json file in its
// agent config dir, which Pi resolves from $PI_CODING_AGENT_DIR (falling back to
// $HOME/.pi/agent). Pi resolves `--provider P --model M` by an exact (provider,
// model id) match against that registry, so routing a gateway model requires the
// provider entry to enumerate its models explicitly. We accept the providers as
// config (not hard-coded) so the gateway URL, key, and model list stay declarative.
//
// When PAPERCLIP_PI_PROVIDERS is set we write {"providers": ...} to a fresh temp
// dir and point PI_CODING_AGENT_DIR at it; the managed dir intentionally replaces
// the host agent dir (credentials travel inside the providers config itself, via
// a literal apiKey or a server-side-expanded {env:VAR} placeholder). For remote
// execution targets, execute.ts ships the dir to the sandbox as a runtime asset
// and repoints PI_CODING_AGENT_DIR at the in-sandbox copy.
export async function preparePiRuntimeConfig(input: {
  env: Record<string, string>;
  /**
   * Fork 31erGER: when an explicit Pi thinking level is configured (`off`,
   * `minimal`, `low`, `medium`, `high`, `xhigh`, `max`), enable `reasoning` and
   * `thinkingLevelMap` on matching custom OpenAI-compatible models that do not
   * explicitly declare `reasoning: false`.
   */
  thinking?: string | null;
  /** Optional model ID (without provider prefix) to scope reasoning enrichment. */
  modelId?: string | null;
  /**
   * Fork 31erGER: link the operator's own Pi extensions, packages and settings
   * into the managed directory. Only for runs on this host; defaults to the
   * deployment-profile setting (see host-agent-config.ts).
   */
  linkHostConfig?: boolean;
  /** The operator's Pi directory; defaults to PI_CODING_AGENT_DIR or ~/.pi/agent. */
  hostAgentDir?: string;
}): Promise<PreparedPiRuntimeConfig> {
  const { text: providerText, resolveEnv } = await readProviderSetting(input.env, "PAPERCLIP_PI_PROVIDERS");
  const { providers, warning } = parseProviderConfig(
    providerText,
    resolveEnv,
  );
  if (!providers) {
    return {
      env: input.env,
      notes: warning ? [warning] : [],
      agentConfigDir: null,
      cleanup: async () => {},
    };
  }

  for (const [name, provider] of Object.entries(providers)) {
    if (!isPlainObject(provider)) continue;
    if (isOpenRouterUrl(provider.baseUrl) || (name === "openrouter" && provider.baseUrl === undefined)) {
      provider.headers = openRouterAttributionHeaders(isPlainObject(provider.headers) ? provider.headers as Record<string, string> : {});
      const models = [
        ...(Array.isArray(provider.models) ? provider.models : []),
        ...(isPlainObject(provider.modelOverrides) ? Object.values(provider.modelOverrides) : []),
      ];
      for (const model of models) {
        if (isPlainObject(model)) model.headers = openRouterAttributionHeaders(isPlainObject(model.headers) ? model.headers as Record<string, string> : {});
      }
    }
  }
  const thinking = input.thinking?.trim() ?? "";
  const enrichedReasoningModels = thinking
    ? enrichProviderModelsForThinking(providers, thinking, input.modelId)
    : [];

  const agentConfigDir = await fs.mkdtemp(path.join(os.tmpdir(), "paperclip-pi-agent-config-"));
  try {
    await fs.writeFile(
      path.join(agentConfigDir, "models.json"),
      `${JSON.stringify({ providers }, null, 2)}\n`,
      "utf8",
    );
  } catch (err) {
    // Never leak the temp dir when the write fails (e.g. disk-full): the
    // caller only receives the cleanup handle on success.
    await fs.rm(agentConfigDir, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }

  // Fork 31erGER: keep the operator's extensions and settings available. A
  // failure here must not block the run; the managed models.json is enough.
  let hostConfigNote: string | null = null;
  if (input.linkHostConfig ?? hostPiConfigLinkEnabled()) {
    const hostAgentDir = input.hostAgentDir ?? resolveHostPiAgentDir();
    try {
      const linked = await linkHostPiAgentConfig(agentConfigDir, hostAgentDir);
      if (linked.length > 0) hostConfigNote = `Linked the host Pi configuration from ${hostAgentDir} into the managed agent dir: ${linked.join(", ")}.`;
    } catch (err) {
      hostConfigNote = `Could not link the host Pi configuration from ${hostAgentDir}: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  return {
    env: {
      ...input.env,
      PI_CODING_AGENT_DIR: agentConfigDir,
    },
    notes: [
      ...(warning ? [warning] : []),
      `Injected ${Object.keys(providers).length} custom Pi provider(s) from PAPERCLIP_PI_PROVIDERS into a managed models.json: ${Object.keys(providers).join(", ")}.`,
      ...(enrichedReasoningModels.length > 0
        ? [`Enabled OpenAI-compatible reasoning_effort mapping for ${enrichedReasoningModels.join(", ")} (thinking=${thinking}).`]
        : []),
      ...(hostConfigNote ? [hostConfigNote] : []),
    ],
    agentConfigDir,
    cleanup: async () => {
      await fs.rm(agentConfigDir, { recursive: true, force: true });
    },
  };
}
