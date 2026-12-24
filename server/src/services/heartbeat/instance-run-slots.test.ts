import { describe, expect, it } from "vitest";
import type { Db } from "@paperclipai/db";
import {
  assertInstanceRunSlotFree,
  InstanceRunSlotsFull,
  readInstanceRunLimit,
  runQueuePriorityTier,
} from "./instance-run-slots.js";

/**
 * Minimal Db stand-in. The first select reads instance settings (with
 * `.limit()`), the second counts running runs (awaited after `.where()`).
 */
function fakeTx(general: Record<string, unknown>, running: number) {
  const executed: unknown[] = [];
  let selects = 0;
  const tx = {
    select: () => {
      selects += 1;
      const isSettings = selects === 1;
      return {
        from: () => ({
          where: () => {
            const rows = isSettings ? [{ general }] : [{ count: running }];
            const result = Promise.resolve(rows) as Promise<unknown[]> & { limit: () => Promise<unknown[]> };
            result.limit = () => Promise.resolve(rows);
            return result;
          },
        }),
      };
    },
    execute: async (query: unknown) => {
      executed.push(query);
      return [];
    },
  };
  return { tx: tx as unknown as Db, executed };
}

describe("instance run slots", () => {
  it("is unlimited in the standard profile without a setting", async () => {
    const { tx } = fakeTx({}, 50);
    expect(await readInstanceRunLimit(tx, "standard")).toBeNull();
  });

  it("defaults to one slot under local_only and honors the setting", async () => {
    expect(await readInstanceRunLimit(fakeTx({}, 0).tx, "local_only")).toBe(1);
    expect(await readInstanceRunLimit(fakeTx({ maxConcurrentAgentRuns: 3 }, 0).tx, "local")).toBe(3);
  });

  it("skips the lock entirely without a limit", async () => {
    const { tx, executed } = fakeTx({}, 99);
    await expect(assertInstanceRunSlotFree(tx, [], "standard")).resolves.toBeUndefined();
    expect(executed).toHaveLength(0);
  });

  it("admits while slots are free and takes the advisory lock", async () => {
    const { tx, executed } = fakeTx({ maxConcurrentAgentRuns: 2 }, 1);
    await expect(assertInstanceRunSlotFree(tx, ["run-a"], "local")).resolves.toBeUndefined();
    expect(executed).toHaveLength(1);
  });

  it("refuses when the instance is full", async () => {
    const { tx } = fakeTx({}, 1);
    await expect(assertInstanceRunSlotFree(tx, [], "local_only")).rejects.toBeInstanceOf(InstanceRunSlotsFull);
  });

  it("blocks both normal and express runs when the run queue is paused, even in standard unlimited profile", async () => {
    const { tx: normalTx } = fakeTx({ runQueuePaused: true }, 0);
    await expect(assertInstanceRunSlotFree(normalTx, [], "standard")).rejects.toBeInstanceOf(InstanceRunSlotsFull);

    const { tx: parallelTx } = fakeTx({ runQueuePaused: true }, 0);
    await expect(
      assertInstanceRunSlotFree(parallelTx, [], "local_only", { parallelizable: true }),
    ).rejects.toBeInstanceOf(InstanceRunSlotsFull);
  });

  it("caps every run at the limit — no express +1 bonus", async () => {
    const { tx: txWithOne } = fakeTx({}, 1);
    await expect(
      assertInstanceRunSlotFree(txWithOne, [], "local_only"),
    ).rejects.toBeInstanceOf(InstanceRunSlotsFull);

    const { tx: txWithThree } = fakeTx({ maxConcurrentAgentRuns: 4 }, 3);
    await expect(
      assertInstanceRunSlotFree(txWithThree, [], "local"),
    ).resolves.toBeUndefined();

    const { tx: txWithFour } = fakeTx({ maxConcurrentAgentRuns: 4 }, 4);
    await expect(
      assertInstanceRunSlotFree(txWithFour, [], "local"),
    ).rejects.toBeInstanceOf(InstanceRunSlotsFull);
  });

  it("runs a non-parallelizable task alone even when the limit allows more", async () => {
    const { tx: busy } = fakeTx({ maxConcurrentAgentRuns: 4 }, 1);
    await expect(
      assertInstanceRunSlotFree(busy, [], "local", { parallelizable: false }),
    ).rejects.toBeInstanceOf(InstanceRunSlotsFull);

    const { tx: idle } = fakeTx({ maxConcurrentAgentRuns: 4 }, 0);
    await expect(
      assertInstanceRunSlotFree(idle, [], "local", { parallelizable: false }),
    ).resolves.toBeUndefined();

    const { tx: unlimitedBusy } = fakeTx({}, 1);
    await expect(
      assertInstanceRunSlotFree(unlimitedBusy, [], "standard", { parallelizable: false }),
    ).rejects.toBeInstanceOf(InstanceRunSlotsFull);
  });

  it("lets parallelizable tasks use the configured limit", async () => {
    const { tx: threeRunning } = fakeTx({ maxConcurrentAgentRuns: 4 }, 3);
    await expect(
      assertInstanceRunSlotFree(threeRunning, [], "local", { parallelizable: true }),
    ).resolves.toBeUndefined();

    const { tx: fourRunning } = fakeTx({ maxConcurrentAgentRuns: 4 }, 4);
    await expect(
      assertInstanceRunSlotFree(fourRunning, [], "local", { parallelizable: true }),
    ).rejects.toBeInstanceOf(InstanceRunSlotsFull);
  });

  it("ranks promoted > CEO board messages > other board messages > background agent tasks", () => {
    const promoted = runQueuePriorityTier({
      invocationSource: "automation",
      contextSnapshot: { prioritySlot: true },
      agentRole: "engineer",
      agentReportsTo: "ceo-1",
    });
    const ceoChat = runQueuePriorityTier({
      invocationSource: "on_demand",
      triggerDetail: "manual",
      contextSnapshot: { triggeredBy: "board", conversationChat: true },
      agentRole: "ceo",
      agentReportsTo: null,
    });
    const workerBoardChat = runQueuePriorityTier({
      invocationSource: "on_demand",
      triggerDetail: "manual",
      contextSnapshot: { triggeredBy: "board", conversationChat: true },
      agentRole: "engineer",
      agentReportsTo: "ceo-1",
    });
    const backgroundTask = runQueuePriorityTier({
      invocationSource: "assignment",
      triggerDetail: "system",
      contextSnapshot: { source: "issue.assigned" },
      agentRole: "engineer",
      agentReportsTo: "ceo-1",
    });

    expect(promoted).toBe(0);
    expect(ceoChat).toBe(1);
    expect(workerBoardChat).toBe(2);
    expect(backgroundTask).toBe(3);

  });
});
