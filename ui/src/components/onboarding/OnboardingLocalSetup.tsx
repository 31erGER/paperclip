import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  formatLocalEndpointHostPort,
  type AiConnectionBinding,
  type LocalInferencePresetId,
} from "@paperclipai/shared";
import { aiConnectionsApi } from "@/api/ai-connections";
import { AiProviderSetup } from "../ai-connections/AiProviderSetup";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";

/**
 * Local inference reuses the same company-scoped connection setup as Apps
 * (fork 31erGER: supports LM Studio, InfVR, llama.cpp, Ollama, and custom local ports).
 */
export function OnboardingLocalSetup({ companyId, agentId, environmentId, value, onChange }: {
  companyId: string;
  agentId?: string;
  environmentId?: string;
  value?: AiConnectionBinding;
  onChange: (binding: AiConnectionBinding) => void;
}) {
  const [openPreset, setOpenPreset] = useState<LocalInferencePresetId | null>(null);
  const accounts = useQuery({
    queryKey: ["ai-connections", companyId],
    queryFn: () => aiConnectionsApi.list(companyId),
  });
  const local = accounts.data?.connections.filter(account => account.companyId === companyId
    && account.routing?.kind === "local" && account.routing.protocol === "chat" && account.status === "connected") ?? [];
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Run a local OpenAI-compatible server on the Paperclip host (such as LM Studio on :1234, InfVR on :8788, llama.cpp, or Ollama) with a tool-capable model. No cloud account is required.
      </p>
      {accounts.isError && (
        <p role="alert" className="text-sm text-destructive">
          Could not load local connections.{" "}
          <Button type="button" variant="ghost" onClick={() => void accounts.refetch()}>Retry</Button>
        </p>
      )}
      {local.length > 0 && (
        <label className="block space-y-2 text-sm">
          Local model connection
          <select
            aria-label="Local model connection"
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={value && value.mode !== "responsible_user" ? value.connectionId : ""}
            onChange={(event) => {
              const account = local.find((entry) => entry.id === event.target.value);
              if (account) {
                onChange({
                  provider: account.provider,
                  method: account.method,
                  mode: account.ownership === "shared" ? "shared" : "delegated",
                  connectionId: account.id,
                  grantId: account.grantId,
                });
              }
            }}
          >
            <option value="" disabled>Select a local connection</option>
            {local.map((account) => {
              const hostPort = formatLocalEndpointHostPort(account.routing?.baseUrl);
              return (
                <option key={account.id} value={account.id}>
                  {hostPort ? `${account.name} · ${hostPort}` : account.name}
                </option>
              );
            })}
          </select>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => setOpenPreset("lmstudio")}>
          Connect LM Studio
        </Button>
        <Button type="button" variant="outline" onClick={() => setOpenPreset("infvr")}>
          Connect InfVR
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpenPreset("custom")}>
          Other local server
        </Button>
      </div>
      <Dialog open={openPreset !== null} onOpenChange={(next) => { if (!next) setOpenPreset(null); }}>
        <DialogContent className="max-h-(--sz-85vh) overflow-y-auto sm:max-w-2xl" onKeyDown={(event) => event.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>Connect a local model server</DialogTitle>
            <DialogDescription>
              Pick a preset or enter your local OpenAI-compatible URL. Models are queried live from the host.
            </DialogDescription>
          </DialogHeader>
          {openPreset && (
            <AiProviderSetup
              key={openPreset}
              companyId={companyId}
              agentId={agentId}
              environmentId={environmentId}
              initialProvider="local"
              initialLocalPreset={openPreset}
              initialProtocol="chat"
              submitLabel="Save connection"
              onCancel={() => setOpenPreset(null)}
              onComplete={(binding) => {
                setOpenPreset(null);
                onChange(binding);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
