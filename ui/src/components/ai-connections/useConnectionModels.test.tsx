// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiConnectionBinding } from "@paperclipai/shared";
import { resolveModelForAiConnectionChange, useConnectionModels } from "./useConnectionModels";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  listConnections: vi.fn(),
  discoverLocalConnectionModels: vi.fn(),
  adapterModels: vi.fn(),
}));

vi.mock("@/api/ai-connections", () => ({
  aiConnectionsApi: {
    list: (...args: unknown[]) => mocks.listConnections(...args),
    discoverLocalConnectionModels: (...args: unknown[]) => mocks.discoverLocalConnectionModels(...args),
  },
}));

vi.mock("@/api/agents", () => ({
  agentsApi: {
    adapterModels: (...args: unknown[]) => mocks.adapterModels(...args),
  },
}));

describe("useConnectionModels OpenRouter refresh", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    mocks.listConnections.mockReset().mockResolvedValue({
      currentUserId: "user-1",
      connections: [
        {
          id: "conn-1",
          grantId: "grant-1",
          provider: "openrouter",
          ownership: "shared",
          isDefault: false,
          ownerUserId: null,
          routing: { kind: "openrouter", protocol: "chat", auth: "bearer", models: [] },
        },
      ],
    });
    mocks.adapterModels
      .mockReset()
      .mockResolvedValueOnce([{ id: "openrouter/org/model-v1", label: "Model V1" }])
      .mockResolvedValueOnce([{ id: "openrouter/org/model-v2", label: "Model V2" }]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("sends refresh: true when explicitly refreshing discovered OpenRouter models", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const binding: AiConnectionBinding = {
      mode: "shared",
      method: "api_key",
      provider: "openrouter",
      connectionId: "conn-1",
      grantId: "grant-1",
    };
    let latest: ReturnType<typeof useConnectionModels> | undefined;

    function Probe() {
      latest = useConnectionModels("company-1", binding, "codex_local");
      return null;
    }

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(latest?.models).toEqual([{ id: "org/model-v1", label: "Model V1" }]);
    });
    expect(mocks.adapterModels).toHaveBeenNthCalledWith(1, "company-1", "opencode_local", {
      provider: "openrouter",
    });

    await act(async () => {
      await latest?.refreshModels?.();
    });

    expect(mocks.adapterModels).toHaveBeenNthCalledWith(2, "company-1", "opencode_local", {
      provider: "openrouter",
      refresh: true,
    });
    await vi.waitFor(() => {
      expect(latest?.models).toEqual([{ id: "org/model-v2", label: "Model V2" }]);
    });
  });

  it("keeps refresh: true across retries when a manual refresh fails transiently", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: 2, retryDelay: 0 } },
    });
    mocks.adapterModels
      .mockReset()
      .mockResolvedValueOnce([{ id: "openrouter/org/model-v1", label: "Model V1" }])
      .mockRejectedValueOnce(new Error("temporary 503"))
      .mockResolvedValueOnce([{ id: "openrouter/org/model-v2", label: "Model V2" }])
      .mockResolvedValueOnce([{ id: "openrouter/org/model-v3", label: "Model V3" }]);

    const binding: AiConnectionBinding = {
      mode: "shared",
      method: "api_key",
      provider: "openrouter",
      connectionId: "conn-1",
      grantId: "grant-1",
    };
    let latest: ReturnType<typeof useConnectionModels> | undefined;

    function Probe() {
      latest = useConnectionModels("company-1", binding, "codex_local");
      return null;
    }

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(latest?.models).toEqual([{ id: "org/model-v1", label: "Model V1" }]);
    });

    await act(async () => {
      await latest?.refreshModels?.();
    });

    expect(mocks.adapterModels).toHaveBeenCalledTimes(3);
    expect(mocks.adapterModels).toHaveBeenNthCalledWith(2, "company-1", "opencode_local", {
      provider: "openrouter",
      refresh: true,
    });
    expect(mocks.adapterModels).toHaveBeenNthCalledWith(3, "company-1", "opencode_local", {
      provider: "openrouter",
      refresh: true,
    });
    await vi.waitFor(() => {
      expect(latest?.models).toEqual([{ id: "org/model-v2", label: "Model V2" }]);
    });

    // After manual refresh settles, ordinary query invalidation should not force refresh.
    await act(async () => {
      await client.invalidateQueries();
    });
    expect(mocks.adapterModels).toHaveBeenNthCalledWith(4, "company-1", "opencode_local", {
      provider: "openrouter",
    });
  });

  it("discovers public Boundless models and applies paperclip/ prefix only for OpenCode", async () => {
    mocks.listConnections.mockReset().mockResolvedValue({
      currentUserId: "user-1",
      connections: [
        {
          id: "conn-boundless",
          grantId: "grant-boundless",
          provider: "openai",
          method: "api_key",
          ownership: "shared",
          isDefault: false,
          ownerUserId: null,
          routing: { kind: "boundless", protocol: "chat", auth: "bearer", region: "us", models: [] },
        },
      ],
    });
    mocks.adapterModels
      .mockReset()
      .mockResolvedValue([{ id: "deepseek/deepseek-v4.1-flash-1017", label: "DeepSeek V4.1 Flash 1017" }]);

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const binding: AiConnectionBinding = {
      mode: "shared",
      method: "api_key",
      provider: "openai",
      connectionId: "conn-boundless",
      grantId: "grant-boundless",
    };
    let opencodeModels: ReturnType<typeof useConnectionModels> | undefined;
    let claudeModels: ReturnType<typeof useConnectionModels> | undefined;

    function Probe() {
      opencodeModels = useConnectionModels("company-1", binding, "opencode_local");
      claudeModels = useConnectionModels("company-1", binding, "claude_local");
      return null;
    }

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(opencodeModels?.models).toEqual([
        { id: "paperclip/deepseek/deepseek-v4.1-flash-1017", label: "DeepSeek V4.1 Flash 1017" },
      ]);
      expect(claudeModels?.models).toEqual([
        { id: "deepseek/deepseek-v4.1-flash-1017", label: "DeepSeek V4.1 Flash 1017" },
      ]);
    });
    expect(mocks.adapterModels).toHaveBeenCalledWith("company-1", "opencode_local", {
      provider: "boundless",
    });
  });

  it("queries live models for saved local connections (LM Studio & InfVR), prefixes paperclip/ for pi_local, and supports refresh", async () => {
    mocks.listConnections.mockReset().mockResolvedValue({
      currentUserId: "user-1",
      connections: [
        {
          id: "conn-lmstudio",
          grantId: "grant-lmstudio",
          companyId: "company-1",
          name: "LM Studio",
          provider: "openai",
          method: "api_key",
          ownership: "shared",
          isDefault: false,
          status: "connected",
          routing: {
            kind: "local",
            protocol: "chat",
            auth: "none",
            baseUrl: "http://localhost:1234/v1",
            models: [],
          },
        },
        {
          id: "conn-infvr",
          grantId: "grant-infvr",
          companyId: "company-1",
          name: "InfVR",
          provider: "openai",
          method: "api_key",
          ownership: "shared",
          isDefault: false,
          status: "connected",
          routing: {
            kind: "local",
            protocol: "chat",
            auth: "none",
            baseUrl: "http://127.0.0.1:8788/v1",
            models: [{ id: "saved-fallback" }],
          },
        },
      ],
    });
    mocks.discoverLocalConnectionModels
      .mockReset()
      .mockResolvedValueOnce({
        baseUrl: "http://localhost:1234/v1",
        source: "lmstudio",
        models: [
          { id: "qwen/qwen3-32b", loaded: true, type: "llm" },
          { id: "gemma-3", loaded: false, type: "llm" },
        ],
      })
      .mockResolvedValueOnce({
        baseUrl: "http://127.0.0.1:8788/v1",
        source: "openai",
        models: [{ id: "infvr-model-1" }],
      })
      .mockResolvedValueOnce({
        baseUrl: "http://localhost:1234/v1",
        source: "lmstudio",
        models: [{ id: "qwen/qwen4-next", loaded: true, type: "llm" }],
      });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const lmsBinding: AiConnectionBinding = {
      mode: "shared",
      method: "api_key",
      provider: "openai",
      connectionId: "conn-lmstudio",
      grantId: "grant-lmstudio",
    };
    const infvrBinding: AiConnectionBinding = {
      mode: "shared",
      method: "api_key",
      provider: "openai",
      connectionId: "conn-infvr",
      grantId: "grant-infvr",
    };
    let piLms: ReturnType<typeof useConnectionModels> | undefined;
    let hermesInfvr: ReturnType<typeof useConnectionModels> | undefined;

    function Probe() {
      piLms = useConnectionModels("company-1", lmsBinding, "pi_local");
      hermesInfvr = useConnectionModels("company-1", infvrBinding, "hermes_local");
      return null;
    }

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(piLms?.models).toEqual([
        { id: "paperclip/qwen/qwen3-32b", label: "qwen/qwen3-32b (loaded)" },
        { id: "paperclip/gemma-3", label: "gemma-3" },
      ]);
      expect(hermesInfvr?.models).toEqual([
        { id: "infvr-model-1", label: "infvr-model-1" },
        { id: "saved-fallback", label: "saved-fallback" },
      ]);
    });
    expect(piLms?.isLocal).toBe(true);
    expect(piLms?.loadedModelIds).toEqual(["paperclip/qwen/qwen3-32b"]);
    expect(hermesInfvr?.connectionName).toBe("InfVR");
    expect(mocks.discoverLocalConnectionModels).toHaveBeenCalledWith("company-1", "conn-lmstudio", "grant-lmstudio");
    expect(mocks.discoverLocalConnectionModels).toHaveBeenCalledWith("company-1", "conn-infvr", "grant-infvr");

    await act(async () => {
      await piLms?.refreshModels?.();
    });

    await vi.waitFor(() => {
      expect(piLms?.models).toEqual([
        { id: "paperclip/qwen/qwen4-next", label: "qwen/qwen4-next (loaded)" },
      ]);
    });
  });

  it("falls back to saved routing.models and exposes error when a local endpoint is offline", async () => {
    mocks.listConnections.mockReset().mockResolvedValue({
      currentUserId: "user-1",
      connections: [
        {
          id: "conn-offline",
          grantId: "grant-offline",
          companyId: "company-1",
          name: "InfVR",
          provider: "openai",
          method: "api_key",
          ownership: "shared",
          isDefault: false,
          status: "connected",
          routing: {
            kind: "local",
            protocol: "chat",
            auth: "none",
            baseUrl: "http://127.0.0.1:8788/v1",
            models: [{ id: "cached-model" }],
          },
        },
      ],
    });
    mocks.discoverLocalConnectionModels.mockReset().mockRejectedValue(
      new Error("Could not reach a model server at http://127.0.0.1:8788/v1 (InfVR)."),
    );

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const binding: AiConnectionBinding = {
      mode: "shared",
      method: "api_key",
      provider: "openai",
      connectionId: "conn-offline",
      grantId: "grant-offline",
    };
    let latest: ReturnType<typeof useConnectionModels> | undefined;

    function Probe() {
      latest = useConnectionModels("company-1", binding, "pi_local");
      return null;
    }

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(latest?.error).toBeInstanceOf(Error);
    });
    expect(latest?.models).toEqual([{ id: "paperclip/cached-model", label: "cached-model" }]);
    expect(latest?.refreshModels).toBeTypeOf("function");
  });
});

describe("resolveModelForAiConnectionChange", () => {
  const pluginConnectionId = "11111111-1111-4111-8111-111111111111";
  const pluginGrantId = "22222222-2222-4222-8222-222222222222";
  const openRouterConnectionId = "33333333-3333-4333-8333-333333333333";
  const openRouterGrantId = "44444444-4444-4444-8444-444444444444";
  const anthropicConnectionId = "55555555-5555-4555-8555-555555555555";
  const anthropicGrantId = "66666666-6666-4666-8666-666666666666";
  const openaiConnectionId = "77777777-7777-4777-8777-777777777777";
  const openaiGrantId = "88888888-8888-4888-8888-888888888888";

  const accounts = {
    currentUserId: "user-1",
    canManageConnections: true,
    pools: [],
    pluginProviders: [
      {
        pluginKey: "fixture.managed-ai",
        slug: "ai-provider-fixture",
        name: "Managed AI",
        description: "Managed AI models",
        protocol: "chat" as const,
        harnesses: ["opencode_local" as const],
        available: true,
        defaultModel: "default",
        models: [
          { id: "pro", label: "Managed Pro" },
          { id: "default", label: "Managed Default" },
        ],
      },
    ],
    connections: [
      {
        id: pluginConnectionId,
        grantId: pluginGrantId,
        companyId: "company-1",
        provider: "openai" as const,
        method: "api_key" as const,
        name: "Company Managed AI",
        ownership: "shared" as const,
        isDefault: false,
        status: "connected" as const,
        routing: {
          kind: "plugin" as const,
          pluginKey: "fixture.managed-ai",
          protocol: "chat" as const,
          auth: "bearer" as const,
          harnesses: ["opencode_local" as const],
          models: [
            { id: "pro", label: "Managed Pro" },
            { id: "default", label: "Managed Default" },
          ],
        },
      },
      {
        id: openRouterConnectionId,
        grantId: openRouterGrantId,
        companyId: "company-1",
        provider: "openrouter" as const,
        method: "api_key" as const,
        name: "Company OpenRouter",
        ownership: "shared" as const,
        isDefault: false,
        status: "connected" as const,
        routing: {
          kind: "openrouter" as const,
          protocol: "chat" as const,
          auth: "bearer" as const,
          models: [],
        },
      },
      {
        id: anthropicConnectionId,
        grantId: anthropicGrantId,
        companyId: "company-1",
        provider: "anthropic" as const,
        method: "api_key" as const,
        name: "Company Anthropic",
        ownership: "shared" as const,
        isDefault: false,
        status: "connected" as const,
      },
      {
        id: openaiConnectionId,
        grantId: openaiGrantId,
        companyId: "company-1",
        provider: "openai" as const,
        method: "api_key" as const,
        name: "Company OpenAI",
        ownership: "shared" as const,
        isDefault: false,
        status: "connected" as const,
      },
    ],
  };

  it("replaces an incompatible OpenCode model with the plugin provider defaultModel", () => {
    expect(
      resolveModelForAiConnectionChange({
        binding: {
          mode: "shared",
          method: "api_key",
          provider: "openai",
          connectionId: pluginConnectionId,
          grantId: pluginGrantId,
        },
        harness: "opencode_local",
        currentModel: "openai/gpt-5.2-codex",
        accounts,
      }),
    ).toEqual({ status: "update", model: "paperclip/default" });
  });

  it("keeps an already compatible plugin model", () => {
    expect(
      resolveModelForAiConnectionChange({
        binding: {
          mode: "shared",
          method: "api_key",
          provider: "openai",
          connectionId: pluginConnectionId,
          grantId: pluginGrantId,
        },
        harness: "opencode_local",
        currentModel: "paperclip/pro",
        accounts,
      }),
    ).toEqual({ status: "keep" });
  });

  it("clears an incompatible model when switching to OpenRouter or a native provider with a different prefix", () => {
    expect(
      resolveModelForAiConnectionChange({
        binding: {
          mode: "shared",
          method: "api_key",
          provider: "openrouter",
          connectionId: openRouterConnectionId,
          grantId: openRouterGrantId,
        },
        harness: "opencode_local",
        currentModel: "openai/gpt-5.2-codex",
        accounts,
      }),
    ).toEqual({ status: "update", model: "" });

    expect(
      resolveModelForAiConnectionChange({
        binding: {
          mode: "shared",
          method: "api_key",
          provider: "anthropic",
          connectionId: anthropicConnectionId,
          grantId: anthropicGrantId,
        },
        harness: "opencode_local",
        currentModel: "openai/gpt-5.2-codex",
        accounts,
      }),
    ).toEqual({ status: "update", model: "" });
  });

  it("keeps a compatible native provider model and defers while a newly created API key connection is pending", () => {
    expect(
      resolveModelForAiConnectionChange({
        binding: {
          mode: "shared",
          method: "api_key",
          provider: "openai",
          connectionId: openaiConnectionId,
          grantId: openaiGrantId,
        },
        harness: "opencode_local",
        currentModel: "openai/gpt-5.2-codex",
        accounts,
      }),
    ).toEqual({ status: "keep" });

    expect(
      resolveModelForAiConnectionChange({
        binding: {
          mode: "shared",
          method: "api_key",
          provider: "openai",
          connectionId: "99999999-9999-4999-8999-999999999999",
          grantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        },
        harness: "opencode_local",
        currentModel: "openai/gpt-5.2-codex",
        accounts,
      }),
    ).toEqual({ status: "pending" });
  });
});
