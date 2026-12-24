import { useEffect, useState } from "react";
import { Check, Cpu, Monitor, Server, Terminal } from "lucide-react";
import {
  defaultLocalConnectionName,
  findLocalInferencePreset,
  inferLocalInferencePresetFromUrl,
  LOCAL_INFERENCE_PRESETS,
  normalizeLocalEndpointInput,
  readLocalUrlPort,
  updateLocalUrlPort,
  type AiProviderRouting,
  type LocalInferencePresetId,
} from "@paperclipai/shared";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";
import { cn } from "@/lib/utils";
import { LocalModelPicker, type LocalModelDiscoveryUiState } from "./LocalModelPicker";

const PROTOCOL_LABELS: Record<AiProviderRouting["protocol"], string> = {
  chat: "Chat Completions",
  responses: "OpenAI Responses",
  messages: "Anthropic Messages",
  bedrock: "Bedrock",
};

const AUTH_LABELS: Record<AiProviderRouting["auth"], string> = {
  none: "No auth",
  bearer: "Bearer token",
  api_key: "API key",
};

function PresetIcon({ id }: { id: LocalInferencePresetId }) {
  if (id === "lmstudio") return <Monitor className="size-4" aria-hidden />;
  if (id === "infvr") return <Server className="size-4" aria-hidden />;
  if (id === "llamacpp") return <Terminal className="size-4" aria-hidden />;
  if (id === "ollama") return <Cpu className="size-4" aria-hidden />;
  return <Server className="size-4" aria-hidden />;
}

/**
 * Fork 31erGER: streamlined setup form for local OpenAI-compatible inference
 * endpoints (LM Studio, InfVR, llama.cpp, Ollama, or custom loopback ports).
 *
 * Keeps preset selection, editable connection name, synced URL/port input,
 * and live model verification front-and-center while tucking API format,
 * optional authentication, and manual model IDs into an Advanced disclosure.
 */
export function LocalEndpointSetupForm({
  companyId,
  initialPreset,
  connectionName,
  onConnectionNameChange,
  baseUrl,
  onBaseUrlChange,
  protocol,
  onProtocolChange,
  initialProtocol,
  auth,
  onAuthChange,
  apiKey,
  onApiKeyChange,
  models,
  onModelsChange,
  disabled,
}: {
  companyId: string;
  initialPreset?: LocalInferencePresetId;
  connectionName: string;
  onConnectionNameChange: (next: string) => void;
  baseUrl: string;
  onBaseUrlChange: (next: string) => void;
  protocol: AiProviderRouting["protocol"];
  onProtocolChange: (next: AiProviderRouting["protocol"]) => void;
  initialProtocol?: AiProviderRouting["protocol"];
  auth: AiProviderRouting["auth"];
  onAuthChange: (next: AiProviderRouting["auth"]) => void;
  apiKey: string;
  onApiKeyChange: (next: string) => void;
  models: string;
  onModelsChange: (next: string) => void;
  disabled?: boolean;
}) {
  const [presetId, setPresetId] = useState<LocalInferencePresetId>(
    () => initialPreset ?? inferLocalInferencePresetFromUrl(baseUrl).id,
  );
  const [nameCustomized, setNameCustomized] = useState(false);
  const [portDraft, setPortDraft] = useState(() => readLocalUrlPort(baseUrl));
  const [discoveryState, setDiscoveryState] = useState<LocalModelDiscoveryUiState>("idle");

  useEffect(() => {
    setPortDraft(readLocalUrlPort(baseUrl));
  }, [baseUrl]);

  const applyPreset = (nextPresetId: LocalInferencePresetId) => {
    const preset = findLocalInferencePreset(nextPresetId);
    setPresetId(nextPresetId);
    onBaseUrlChange(preset.defaultBaseUrl);
    setPortDraft(String(preset.defaultPort));
    if (!initialProtocol) {
      onProtocolChange(preset.defaultProtocol);
    }
    onAuthChange(preset.defaultAuth);
    if (preset.defaultAuth === "none") {
      onApiKeyChange("");
    }
    onModelsChange("");
    if (!nameCustomized) {
      onConnectionNameChange(defaultLocalConnectionName(nextPresetId, preset.defaultBaseUrl));
    }
  };

  const handleUrlChange = (raw: string) => {
    onBaseUrlChange(raw);
    const inferred = inferLocalInferencePresetFromUrl(raw);
    setPresetId(inferred.id);
    if (!nameCustomized) {
      onConnectionNameChange(defaultLocalConnectionName(inferred.id, raw));
    }
  };

  const handleUrlBlur = () => {
    const normalized = normalizeLocalEndpointInput(baseUrl);
    if (normalized && normalized !== baseUrl) {
      onBaseUrlChange(normalized);
      const inferred = inferLocalInferencePresetFromUrl(normalized);
      setPresetId(inferred.id);
      if (!nameCustomized) {
        onConnectionNameChange(defaultLocalConnectionName(inferred.id, normalized));
      }
    }
  };

  const handlePortChange = (rawPort: string) => {
    const digits = rawPort.replace(/[^\d]/g, "").slice(0, 5);
    setPortDraft(digits);
    if (!digits) return;
    const nextUrl = updateLocalUrlPort(baseUrl, digits);
    if (nextUrl !== baseUrl) {
      onBaseUrlChange(nextUrl);
      const inferred = inferLocalInferencePresetFromUrl(nextUrl);
      setPresetId(inferred.id);
      if (!nameCustomized) {
        onConnectionNameChange(defaultLocalConnectionName(inferred.id, nextUrl));
      }
    }
  };

  const probeUrl = normalizeLocalEndpointInput(baseUrl) || baseUrl;
  const showManualFallbackDirectly = discoveryState === "error" || discoveryState === "empty";

  const manualModelField = (
    <label className="block space-y-2 text-xs text-muted-foreground">
      Model IDs (comma separated, optional)
      <Input
        aria-label="Model IDs"
        className="font-mono"
        placeholder="e.g. qwen3-coder, llama-3.3-70b"
        value={models}
        onChange={(event) => onModelsChange(event.target.value)}
        disabled={disabled}
      />
      <span className="block">
        Used as a fallback list if the server is offline when configuring an agent.
      </span>
    </label>
  );

  return (
    <div className="space-y-5" data-testid="local-endpoint-setup-form">
      <fieldset className="space-y-2" disabled={disabled}>
        <legend className="text-xs font-medium text-muted-foreground">
          Local server preset
        </legend>
        <div
          role="radiogroup"
          aria-label="Local server preset"
          className="grid grid-cols-2 gap-2 sm:grid-cols-3"
        >
          {LOCAL_INFERENCE_PRESETS.map((preset) => {
            const selected = preset.id === presetId;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => applyPreset(preset.id)}
                className={cn(
                  "relative flex flex-col items-start gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "border-foreground/40 bg-accent"
                    : "border-border bg-card hover:bg-accent/40",
                )}
              >
                <span className="flex w-full items-center gap-2 text-sm font-medium text-foreground">
                  <PresetIcon id={preset.id} />
                  <span className="truncate">{preset.name}</span>
                  {selected ? <Check className="ml-auto size-3.5 shrink-0" aria-hidden /> : null}
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {preset.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <label className="block space-y-2 text-xs text-muted-foreground">
        Connection name
        <Input
          aria-label="Connection name"
          placeholder="e.g. InfVR or LM Studio"
          value={connectionName}
          onChange={(event) => {
            setNameCustomized(true);
            onConnectionNameChange(event.target.value);
          }}
          disabled={disabled}
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block space-y-2 text-xs text-muted-foreground sm:col-span-3">
          Provider URL
          <Input
            aria-label="Provider URL"
            className="font-mono"
            placeholder="http://127.0.0.1:8788/v1"
            value={baseUrl}
            onChange={(event) => handleUrlChange(event.target.value)}
            onBlur={handleUrlBlur}
            disabled={disabled}
            spellCheck={false}
          />
        </label>
        <label className="block space-y-2 text-xs text-muted-foreground">
          Port
          <Input
            aria-label="Port"
            className="font-mono"
            inputMode="numeric"
            placeholder="8788"
            value={portDraft}
            onChange={(event) => handlePortChange(event.target.value)}
            disabled={disabled}
          />
        </label>
      </div>

      <LocalModelPicker
        companyId={companyId}
        baseUrl={probeUrl}
        apiKey={auth !== "none" ? apiKey : undefined}
        value={models}
        onChange={onModelsChange}
        disabled={disabled}
        presetId={presetId}
        onApplySuggestedUrl={(suggested) => {
          onBaseUrlChange(suggested);
          const inferred = inferLocalInferencePresetFromUrl(suggested);
          setPresetId(inferred.id);
        }}
        onDiscoveryStateChange={setDiscoveryState}
      />

      {showManualFallbackDirectly ? manualModelField : null}

      <details
        className="rounded-lg border border-border px-3 py-2.5"
        open={auth !== "none" || (Boolean(initialProtocol) && initialProtocol !== "chat")}
      >
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
          Advanced · {PROTOCOL_LABELS[protocol]} · {AUTH_LABELS[auth]}
        </summary>
        <div className="mt-4 space-y-4">
          <label className="block space-y-2 text-xs text-muted-foreground">
            API format
            <Select
              value={protocol}
              onValueChange={(next) => {
                onProtocolChange(next as AiProviderRouting["protocol"]);
                if (next !== "messages" && auth === "api_key") {
                  onAuthChange("bearer");
                }
              }}
              disabled={disabled || Boolean(initialProtocol)}
            >
              <SelectTrigger aria-label="API format" className={cn("w-full", ANALYTICS_MASK_CLASS)}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className={ANALYTICS_MASK_CLASS}>
                <SelectItem value="chat">
                  Chat Completions · Pi, Hermes, OpenCode
                </SelectItem>
                <SelectItem value="responses">
                  OpenAI Responses · Codex
                </SelectItem>
                <SelectItem value="messages">
                  Anthropic Messages · Claude
                </SelectItem>
              </SelectContent>
            </Select>
          </label>

          <label className="block space-y-2 text-xs text-muted-foreground">
            Authentication
            <Select
              value={auth}
              onValueChange={(next) => onAuthChange(next as AiProviderRouting["auth"])}
              disabled={disabled}
            >
              <SelectTrigger aria-label="Authentication" className={cn("w-full", ANALYTICS_MASK_CLASS)}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className={ANALYTICS_MASK_CLASS}>
                <SelectItem value="none">No authentication</SelectItem>
                <SelectItem value="bearer">Bearer token</SelectItem>
                {protocol === "messages" && (
                  <SelectItem value="api_key">API key · x-api-key</SelectItem>
                )}
              </SelectContent>
            </Select>
          </label>

          {auth !== "none" && (
            <label className="block space-y-2 text-xs text-muted-foreground">
              API key
              <Input
                aria-label="API key"
                type="password"
                autoComplete="new-password"
                value={apiKey}
                onChange={(event) => onApiKeyChange(event.target.value)}
                disabled={disabled}
              />
            </label>
          )}

          {!showManualFallbackDirectly ? manualModelField : null}
        </div>
      </details>
    </div>
  );
}
