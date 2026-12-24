// fork 31erGER: route tests for GET /companies/:companyId/ai-connections/:connectionId/local-models
import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { errorHandler } from "../middleware/error-handler.js";

const mockDiscoverLocalConnectionModels = vi.hoisted(() => vi.fn());
const mockManagementGuard = vi.hoisted(() =>
  vi.fn(() => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next()),
);

vi.mock("../services/ai-connections.js", () => ({
  aiConnectionService: () => ({
    discoverLocalConnectionModels: mockDiscoverLocalConnectionModels,
    list: vi.fn(async () => []),
    probeUsage: vi.fn(),
    accountIdentity: vi.fn(),
    save: vi.fn(),
    setDefault: vi.fn(),
    updateSettings: vi.fn(),
  }),
}));

vi.mock("./connection-management-authz.js", () => ({
  connectionManagementGuard: () => mockManagementGuard,
  connectionRequestActor: () => ({ actorType: "user", actorId: "local-board" }),
  connectionRequestContext: () => ({}),
  connectionRequestUserId: () => "local-board",
  aiLoginUserAction: vi.fn(async () => ({})),
  filterConnectionManagementRows: vi.fn(async (_db, _req, _cap, rows) => rows),
}));

vi.mock("../services/local-ai-login.js", () => ({
  localAiLoginService: () => ({}),
}));

vi.mock("../services/ai-connection-router.js", () => ({
  aiConnectionRouterService: () => ({}),
}));

vi.mock("../services/ai-provider-plugins.js", () => ({
  aiProviderPluginService: () => ({ listProviders: vi.fn(async () => []) }),
}));

import { aiConnectionRoutes } from "./ai-connections.js";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_COMPANY_ID = "22222222-2222-4222-8222-222222222222";
const CONNECTION_ID = "33333333-3333-4333-8333-333333333333";
const GRANT_ID = "44444444-4444-4444-8444-444444444444";

function buildApp(actor: Express.Request["actor"]) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.actor = actor;
    next();
  });
  app.use(aiConnectionRoutes({} as never));
  app.use(errorHandler);
  return app;
}

describe("GET /companies/:companyId/ai-connections/:connectionId/local-models", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDiscoverLocalConnectionModels.mockResolvedValue({
      baseUrl: "http://127.0.0.1:8788/v1",
      source: "openai",
      models: [{ id: "infvr/qwen3-32b" }],
    });
  });

  it("queries live models for a board operator with company access and disables caching", async () => {
    const app = buildApp({
      type: "board",
      source: "local_implicit",
      userId: "local-board",
      companyIds: [COMPANY_ID],
      isInstanceAdmin: true,
    });
    const response = await request(app)
      .get(`/companies/${COMPANY_ID}/ai-connections/${CONNECTION_ID}/local-models?grantId=${GRANT_ID}`);

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toEqual({
      baseUrl: "http://127.0.0.1:8788/v1",
      source: "openai",
      models: [{ id: "infvr/qwen3-32b" }],
    });
    expect(mockDiscoverLocalConnectionModels).toHaveBeenCalledWith(
      COMPANY_ID,
      "local-board",
      CONNECTION_ID,
      GRANT_ID,
      expect.objectContaining({ actorType: "user", actorId: "local-board" }),
    );
  });

  it("rejects agent actors (operator-only route)", async () => {
    const app = buildApp({
      type: "agent",
      source: "agent_jwt",
      agentId: "55555555-5555-4555-8555-555555555555",
      companyId: COMPANY_ID,
      onBehalfOfUserId: "local-board",
    });
    const response = await request(app)
      .get(`/companies/${COMPANY_ID}/ai-connections/${CONNECTION_ID}/local-models`);

    expect(response.status).toBe(403);
    expect(mockDiscoverLocalConnectionModels).not.toHaveBeenCalled();
  });

  it("enforces company access", async () => {
    const app = buildApp({
      type: "board",
      source: "session",
      userId: "user-1",
      companyIds: [OTHER_COMPANY_ID],
      isInstanceAdmin: false,
    });
    const response = await request(app)
      .get(`/companies/${COMPANY_ID}/ai-connections/${CONNECTION_ID}/local-models`);

    expect(response.status).toBe(403);
    expect(mockDiscoverLocalConnectionModels).not.toHaveBeenCalled();
  });

  it("rejects malformed connectionId or grantId with 422", async () => {
    const app = buildApp({
      type: "board",
      source: "local_implicit",
      userId: "local-board",
      companyIds: [COMPANY_ID],
      isInstanceAdmin: true,
    });
    const badConn = await request(app)
      .get(`/companies/${COMPANY_ID}/ai-connections/not-a-uuid/local-models`);
    expect(badConn.status).toBe(422);

    const badGrant = await request(app)
      .get(`/companies/${COMPANY_ID}/ai-connections/${CONNECTION_ID}/local-models?grantId=bad`);
    expect(badGrant.status).toBe(422);
    expect(mockDiscoverLocalConnectionModels).not.toHaveBeenCalled();
  });
});
