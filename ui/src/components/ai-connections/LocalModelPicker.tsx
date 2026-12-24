import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Loader2, RefreshCw, Search } from "lucide-react";
import {
  findLocalInferencePreset,
  inferLocalInferencePresetFromUrl,
  type LocalInferencePresetId,
} from "@paperclipai/shared";
import { aiConnectionsApi } from "@/api/ai-connections";
import { describeError } from "@/api/errors";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";

/** Comma-separated model IDs, as the connection form stores them. */
function parseIds(value: string): string[] {
  return value.split(",").map((id) => id.trim()).filter(Boolean);
}

/** Wait until typing pauses before asking the server again. */
function useSettled<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

export type LocalModelDiscoveryUiState = "idle" | "loading" | "connected" | "empty" | "error";

/**
 * Fork 31erGER: pick model IDs from a local model server (LM Studio, InfVR,
 * llama.cpp, Ollama) instead of typing them. The Paperclip server asks the
 * model server, because "localhost" means the host where agents run, not the
 * browser's machine.
 */
export function LocalModelPicker({
  companyId,
  baseUrl,
  apiKey,
  value,
  onChange,
  disabled,
  presetId,
  onApplySuggestedUrl,
  onDiscoveryStateChange,
}: {
  companyId: string;
  baseUrl: string;
  apiKey?: string;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  presetId?: LocalInferencePresetId;
  onApplySuggestedUrl?: (suggestedUrl: string) => void;
  onDiscoveryStateChange?: (state: LocalModelDiscoveryUiState) => void;
}) {
  const settledUrl = useSettled(baseUrl.trim(), 400);
  const settledKey = useSettled(apiKey?.trim() ?? "", 400);
  const [filter, setFilter] = useState("");
  const discovery = useQuery({
    queryKey: ["local-model-discovery", companyId, settledUrl, settledKey],
    queryFn: () => aiConnectionsApi.discoverLocalModels(companyId, {
      baseUrl: settledUrl,
      ...(settledKey ? { apiKey: settledKey } : {}),
    }),
    enabled: Boolean(settledUrl) && !disabled,
    retry: false,
    staleTime: 0,
  });
  const selected = parseIds(value);
  const models = discovery.data?.models ?? [];
  const loadedCount = models.filter((model) => model.loaded).length;
  const preset = presetId
    ? findLocalInferencePreset(presetId)
    : inferLocalInferencePresetFromUrl(settledUrl);

  const uiState: LocalModelDiscoveryUiState = !settledUrl
    ? "idle"
    : discovery.isFetching && !discovery.data
      ? "loading"
      : discovery.isError
        ? "error"
        : discovery.data
          ? models.length > 0
            ? "connected"
            : "empty"
          : "idle";

  useEffect(() => {
    onDiscoveryStateChange?.(uiState);
  }, [uiState, onDiscoveryStateChange]);

  // Preselect once per server: the loaded models, or the only model there is.
  const preselectedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!discovery.data) return;
    const scope = discovery.data.suggestedBaseUrl ?? discovery.data.baseUrl;
    if (preselectedFor.current === scope) return;
    preselectedFor.current = scope;
    if (parseIds(value).length > 0) return;
    const loaded = discovery.data.models.filter((model) => model.loaded).map((model) => model.id);
    const initial = loaded.length > 0 ? loaded : discovery.data.models.length === 1 ? [discovery.data.models[0]!.id] : [];
    if (initial.length > 0) onChange(initial.join(", "));
  }, [discovery.data, value, onChange]);

  const filteredModels = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return models;
    return models.filter((model) => model.id.toLowerCase().includes(q));
  }, [models, filter]);

  const toggle = (id: string, checked: boolean) => {
    const next = checked ? [...selected.filter((entry) => entry !== id), id] : selected.filter((entry) => entry !== id);
    onChange(next.join(", "));
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3" data-testid="local-model-picker">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          {uiState === "connected" ? (
            <>
              <CheckCircle2 className="size-4 shrink-0 text-foreground" aria-hidden />
              <span className="font-medium text-foreground">
                Connected · {models.length} {models.length === 1 ? "model" : "models"}
              </span>
              {loadedCount > 0 ? (
                <Badge variant="secondary">{loadedCount} loaded</Badge>
              ) : null}
            </>
          ) : uiState === "loading" ? (
            <span className="text-muted-foreground">Checking endpoint…</span>
          ) : (
            <span className="font-medium text-muted-foreground">Models on the server</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {models.length > 1 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={() => onChange(models.map((m) => m.id).join(", "))}
              >
                Select all
              </Button>
              {selected.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={() => onChange("")}
                >
                  Clear
                </Button>
              )}
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled || !settledUrl || discovery.isFetching}
            onClick={() => void discovery.refetch()}
          >
            {discovery.isFetching ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            Reload models
          </Button>
        </div>
      </div>

      {discovery.data?.suggestedBaseUrl && onApplySuggestedUrl ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs">
          <span className="text-muted-foreground">
            Endpoint responded at <span className="font-mono text-foreground">{discovery.data.suggestedBaseUrl}</span>
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => onApplySuggestedUrl(discovery.data!.suggestedBaseUrl!)}
          >
            Use {discovery.data.suggestedBaseUrl}
          </Button>
        </div>
      ) : null}

      {discovery.isFetching && !discovery.data ? (
        <p role="status" className="text-sm text-muted-foreground">
          Querying models from <span className="font-mono">{settledUrl}</span>…
        </p>
      ) : discovery.isError ? (
        <div role="alert" className="space-y-1.5 text-sm text-destructive">
          <p>{describeError(discovery.error).body}</p>
        </div>
      ) : discovery.data && models.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">
          The server answered, but lists no models yet. {preset.startHint}
        </p>
      ) : models.length > 0 ? (
        <div className="space-y-2">
          {models.length > 6 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" aria-hidden />
              <Input
                aria-label="Filter discovered models"
                placeholder="Filter models…"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                disabled={disabled}
                className="h-8 pl-8 text-xs"
              />
            </div>
          )}
          <ul className="max-h-60 space-y-1 overflow-y-auto rounded-md border border-border bg-background p-2" aria-label="Available models">
            {filteredModels.length === 0 ? (
              <li className="px-1 py-1 text-xs text-muted-foreground">No matching models.</li>
            ) : (
              filteredModels.map((model) => {
                const checked = selected.includes(model.id);
                const inputId = `local-model-${model.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
                return (
                  <li key={model.id} className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-accent/40">
                    <Checkbox
                      id={inputId}
                      checked={checked}
                      disabled={disabled}
                      onCheckedChange={(state) => toggle(model.id, state === true)}
                      aria-label={model.id}
                    />
                    <label htmlFor={inputId} className="min-w-0 flex-1 cursor-pointer truncate font-mono text-sm text-foreground">
                      {model.id}
                    </label>
                    {model.loaded ? <Badge variant="secondary">loaded</Badge> : null}
                  </li>
                );
              })
            )}
          </ul>
        </div>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Models are also queried live whenever you configure an agent. Selecting models here is optional and used as a fallback if the server is offline.
      </p>
    </div>
  );
}
