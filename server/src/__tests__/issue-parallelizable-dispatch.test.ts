// fork 31erGER: flipping an issue to parallelizable must redrive the queue
// immediately so a queued task claims a free slot without waiting for the
// 30s redrive safety net or the next run settle.
import { randomUUID } from "node:crypto";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { companies, createDb, issues } from "@paperclipai/db";
import { getEmbeddedPostgresTestSupport, startEmbeddedPostgresTestDatabase } from "./helpers/embedded-postgres.js";
import { issueRoutes } from "../routes/issues.js";
import { errorHandler } from "../middleware/index.js";

const resumeQueuedRunsAfterDrain = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("../services/heartbeat.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../services/heartbeat.js")>();
  const stub = new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === "resumeQueuedRunsAfterDrain") return resumeQueuedRunsAfterDrain;
        if (typeof prop === "symbol") return undefined;
        return (..._args: unknown[]) => undefined;
      },
    },
  );
  return { ...original, heartbeatService: () => stub };
});

const support = await getEmbeddedPostgresTestSupport();
const describePostgres = support.supported ? describe : describe.skip;

describePostgres("parallelizable flip triggers a queue redrive", () => {
  let db: ReturnType<typeof createDb>;
  let database: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  const companyId = randomUUID();
  const issueId = randomUUID();
  const alreadyParallelId = randomUUID();
  const flipAgainId = randomUUID();

  beforeAll(async () => {
    database = await startEmbeddedPostgresTestDatabase("paperclip-parallelizable-dispatch-");
    db = createDb(database.connectionString);
    await db.insert(companies).values({
      id: companyId, name: "Paperclip", issuePrefix: "PAR", defaultResponsibleUserId: "board-user",
      requireBoardApprovalForNewAgents: false,
    });
    await db.insert(issues).values([
      { id: issueId, companyId, title: "Queued task", identifier: "PAR-1", issueNumber: 1, status: "todo", parallelizable: false },
      { id: alreadyParallelId, companyId, title: "Already parallel", identifier: "PAR-2", issueNumber: 2, status: "todo", parallelizable: true },
      { id: flipAgainId, companyId, title: "Fresh flip", identifier: "PAR-3", issueNumber: 3, status: "todo", parallelizable: false },
    ]);
  }, 30_000);
  afterAll(async () => { await database?.cleanup(); });

  const boardActor = { type: "board", userId: "board-user", source: "local_implicit", isInstanceAdmin: true } as Express.Request["actor"];
  function app() {
    const instance = express();
    instance.use(express.json());
    instance.use((req, _res, next) => { req.actor = boardActor; next(); });
    instance.use("/api", issueRoutes(db, {} as never));
    instance.use(errorHandler);
    return instance;
  }

  it("redrives the queue when parallelizable flips false -> true", async () => {
    resumeQueuedRunsAfterDrain.mockClear();
    const response = await request(app()).patch(`/api/issues/${issueId}`).send({ parallelizable: true });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(resumeQueuedRunsAfterDrain).toHaveBeenCalledTimes(1);
    expect(resumeQueuedRunsAfterDrain).toHaveBeenCalledWith({ companyId });
  });

  it("does not redrive when parallelizable flips true -> false", async () => {
    resumeQueuedRunsAfterDrain.mockClear();
    const response = await request(app()).patch(`/api/issues/${alreadyParallelId}`).send({ parallelizable: false });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(resumeQueuedRunsAfterDrain).not.toHaveBeenCalled();
  });

  it("does not redrive when parallelizable is unchanged", async () => {
    resumeQueuedRunsAfterDrain.mockClear();
    const response = await request(app()).patch(`/api/issues/${issueId}`).send({ title: "Renamed task" });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(resumeQueuedRunsAfterDrain).not.toHaveBeenCalled();
  });

  it("still returns 200 when the redrive fails", async () => {
    resumeQueuedRunsAfterDrain.mockClear();
    resumeQueuedRunsAfterDrain.mockRejectedValueOnce(new Error("dispatch unavailable"));
    const response = await request(app()).patch(`/api/issues/${flipAgainId}`).send({ parallelizable: true });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(resumeQueuedRunsAfterDrain).toHaveBeenCalledTimes(1);
  });
});