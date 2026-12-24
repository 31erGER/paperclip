// @vitest-environment jsdom
// fork 31erGER: tests for LocalEndpointSetupForm & AiProviderSetup local presets (LM Studio, InfVR)
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listConnections: vi.fn(),
  createConnection: vi.fn(),
  discoverLocalModels: vi.fn(),
  listAgents: vi.fn(),
  profile: "local_only" as "standard" | "local" | "local_only",
}));

vi.mock("@/api/ai-connections", () => ({
  aiConnectionsApi: {
    list: (...args: unknown[]) => mocks.listConnections(...args),
    create: (...args: unknown[]) => mocks.createConnection(...args),
    discoverLocalModels: (...args: unknown[]) => mocks.discoverLocalModels(...args),
  },
}));

vi.mock("@/api/agents", () => ({
  agentsApi: {
    list: (...args: unknown[]) => mocks.listAgents(...args),
  },
}));

vi.mock("@/hooks/useDeploymentProfile", () => ({
  useDeploymentProfile: () => ({
    profile: mocks.profile,
    isLocal: mocks.profile !== "standard",
    showCostMetrics: mocks.profile !== "local_only",
    loaded: true,
  }),
}));

vi.mock("@/features/connections/ConnectionSetupFlow", () => ({
  ConnectionAccessDefaults: () => <div data-testid="connection-access-defaults" />,
  connectionDefaultSummarySentence: () => "Shared with all agents",
}));

import { AiProviderSetup } from "./AiProviderSetup";

let root: Root;
let container: HTMLDivElement;

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.clearAllMocks();
  mocks.profile = "local_only";
  mocks.listConnections.mockResolvedValue({
    currentUserId: "local-board",
    canManageConnections: true,
    connections: [],
  });
  mocks.listAgents.mockResolvedValue([]);
  mocks.createConnection.mockResolvedValue({
    connectionId: "11111111-1111-4111-8111-111111111111",
    grantId: "22222222-2222-4222-8222-222222222222",
  });
  mocks.discoverLocalModels.mockImplementation(async (_companyId: string, req: { baseUrl: string }) => {
    if (req.baseUrl === "http://127.0.0.1:8788/v1") {
      return {
        baseUrl: req.baseUrl,
        source: "openai",
        models: [{ id: "infvr/qwen3-32b" }],
      };
    }
    if (req.baseUrl === "http://127.0.0.1:8788") {
      return {
        baseUrl: req.baseUrl,
        suggestedBaseUrl: "http://127.0.0.1:8788/v1",
        source: "openai",
        models: [{ id: "infvr/qwen3-32b" }],
      };
    }
    return {
      baseUrl: req.baseUrl,
      source: "lmstudio",
      models: [{ id: "qwen/qwen3-coder", loaded: true, type: "llm" }],
    };
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("LocalEndpointSetupForm via AiProviderSetup", () => {
  it("promotes LM Studio and InfVR to the top in local_only profile and creates an InfVR connection in 1 click", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onComplete = vi.fn();

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <AiProviderSetup companyId="comp-1" onCancel={vi.fn()} onComplete={onComplete} />
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(container.textContent).toContain("InfVR");
      expect(container.textContent).toContain("LM Studio");
    });

    const infvrChoice = [...container.querySelectorAll("button")].find((btn) => btn.textContent?.includes("InfVR"));
    expect(infvrChoice).toBeDefined();
    await act(async () => {
      infvrChoice!.click();
    });

    const nameInput = container.querySelector<HTMLInputElement>('input[aria-label="Connection name"]')!;
    const urlInput = container.querySelector<HTMLInputElement>('input[aria-label="Provider URL"]')!;
    const portInput = container.querySelector<HTMLInputElement>('input[aria-label="Port"]')!;
    expect(nameInput.value).toBe("InfVR");
    expect(urlInput.value).toBe("http://127.0.0.1:8788/v1");
    expect(portInput.value).toBe("8788");

    await vi.waitFor(() => {
      expect(container.textContent).toContain("infvr/qwen3-32b");
      expect(container.textContent).toContain("Connected · 1 model");
    });

    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    await vi.waitFor(() => {
      expect(mocks.createConnection).toHaveBeenCalledTimes(1);
    });
    expect(mocks.createConnection).toHaveBeenCalledWith(
      "comp-1",
      expect.objectContaining({
        name: "InfVR",
        provider: "openai",
        method: "api_key",
        ownership: "shared",
        allAgents: true,
        routing: expect.objectContaining({
          kind: "local",
          protocol: "chat",
          auth: "none",
          baseUrl: "http://127.0.0.1:8788/v1",
          models: [{ id: "infvr/qwen3-32b" }],
        }),
      }),
    );
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("defaults local endpoints to company-shared / all agents even when opened from an agent runtime screen", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onComplete = vi.fn();

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <AiProviderSetup
            companyId="comp-1"
            agentId="33333333-3333-4333-8333-333333333333"
            initialProvider="local"
            initialLocalPreset="infvr"
            onCancel={vi.fn()}
            onComplete={onComplete}
          />
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(container.textContent).toContain("infvr/qwen3-32b");
    });

    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    await vi.waitFor(() => {
      expect(mocks.createConnection).toHaveBeenCalledTimes(1);
    });
    expect(mocks.createConnection).toHaveBeenCalledWith(
      "comp-1",
      expect.objectContaining({
        name: "InfVR",
        ownership: "shared",
        allAgents: true,
      }),
    );
  });

  it("syncs Port <-> URL, preserves user-customized connection names across preset switches, and applies suggested /v1 URLs", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <AiProviderSetup
            companyId="comp-1"
            initialProvider="local"
            initialLocalPreset="lmstudio"
            onCancel={vi.fn()}
            onComplete={vi.fn()}
          />
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(container.querySelector('input[aria-label="Provider URL"]')).not.toBeNull();
    });

    const nameInput = container.querySelector<HTMLInputElement>('input[aria-label="Connection name"]')!;
    const urlInput = container.querySelector<HTMLInputElement>('input[aria-label="Provider URL"]')!;
    const portInput = container.querySelector<HTMLInputElement>('input[aria-label="Port"]')!;
    expect(nameInput.value).toBe("LM Studio");
    expect(urlInput.value).toBe("http://localhost:1234/v1");
    expect(portInput.value).toBe("1234");

    // Changing port updates the URL and inferred preset name before manual rename.
    await act(async () => {
      setInputValue(portInput, "8788");
    });
    expect(urlInput.value).toBe("http://localhost:8788/v1");
    expect(nameInput.value).toBe("InfVR");

    // Customizing the name preserves it when switching presets.
    await act(async () => {
      setInputValue(nameInput, "My Workstation Wrapper");
    });
    const infvrRadio = [...container.querySelectorAll('[role="radio"]')].find((el) => el.textContent?.includes("InfVR")) as HTMLButtonElement;
    await act(async () => {
      infvrRadio.click();
    });
    expect(urlInput.value).toBe("http://127.0.0.1:8788/v1");
    expect(nameInput.value).toBe("My Workstation Wrapper");

    // Entering a URL without /v1 offers the one-click /v1 fix button.
    await act(async () => {
      setInputValue(urlInput, "http://127.0.0.1:8788");
    });
    await vi.waitFor(() => {
      expect(container.textContent).toContain("Use http://127.0.0.1:8788/v1");
    });
    const fixButton = [...container.querySelectorAll("button")].find((btn) =>
      btn.textContent?.includes("Use http://127.0.0.1:8788/v1"),
    )!;
    await act(async () => {
      fixButton.click();
    });
    expect(urlInput.value).toBe("http://127.0.0.1:8788/v1");
  });
});
