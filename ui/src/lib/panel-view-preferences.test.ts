// @vitest-environment jsdom
// fork 31erGER: tests for persisted Tasks (list/board) and Agents (list/org) view preferences.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  RUN_QUEUE_SHOW_HEARTBEATS_STORAGE_KEY,
  agentsViewStorageKey,
  hasSavedAgentsViewMode,
  loadAgentsViewMode,
  loadRunQueueShowHeartbeats,
  loadTaskLayoutMode,
  saveAgentsViewMode,
  saveRunQueueShowHeartbeats,
  saveTaskLayoutMode,
  taskLayoutStorageKey,
} from "./panel-view-preferences";

describe("panel-view-preferences", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("remembers Tasks list/kanban layout per company with global fallback for new companies", () => {
    expect(loadTaskLayoutMode("comp-a", "list")).toBe("list");

    saveTaskLayoutMode("comp-a", "board");
    expect(loadTaskLayoutMode("comp-a", "list")).toBe("board");
    // A second company with no explicit choice inherits the last-used mode.
    expect(loadTaskLayoutMode("comp-b", "list")).toBe("board");

    // Explicit override on comp-b stays isolated from comp-a.
    saveTaskLayoutMode("comp-b", "list");
    expect(loadTaskLayoutMode("comp-b", "board")).toBe("list");
    expect(loadTaskLayoutMode("comp-a", "list")).toBe("board");
  });

  it("remembers Agents list/organigram view per company with global fallback and ignores corrupt data", () => {
    expect(hasSavedAgentsViewMode("comp-a")).toBe(false);
    expect(loadAgentsViewMode("comp-a", "list")).toBe("list");

    saveAgentsViewMode("comp-a", "org");
    expect(hasSavedAgentsViewMode("comp-a")).toBe(true);
    expect(loadAgentsViewMode("comp-a", "list")).toBe("org");
    expect(loadAgentsViewMode("comp-b", "list")).toBe("org");

    saveAgentsViewMode("comp-b", "list");
    expect(loadAgentsViewMode("comp-b", "org")).toBe("list");
    expect(loadAgentsViewMode("comp-a", "list")).toBe("org");

    // Invalid/corrupted values fall back safely.
    localStorage.setItem(agentsViewStorageKey("comp-c"), "bogus");
    localStorage.setItem(agentsViewStorageKey(null), "bogus");
    expect(loadAgentsViewMode("comp-c", "org")).toBe("org");
    expect(hasSavedAgentsViewMode("comp-c")).toBe(false);

    localStorage.setItem(taskLayoutStorageKey("comp-c"), "bogus");
    localStorage.setItem(taskLayoutStorageKey(null), "bogus");
    expect(loadTaskLayoutMode("comp-c", "list")).toBe("list");
  });

  it("handles storage errors gracefully without throwing", () => {
    const brokenStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota exceeded");
      },
    };
    expect(() => saveTaskLayoutMode("comp-a", "board", brokenStorage)).not.toThrow();
    expect(() => saveAgentsViewMode("comp-a", "org", brokenStorage)).not.toThrow();
    expect(() => saveRunQueueShowHeartbeats(false, brokenStorage)).not.toThrow();
    expect(loadTaskLayoutMode("comp-a", "list", brokenStorage)).toBe("list");
    expect(loadAgentsViewMode("comp-a", "org", brokenStorage)).toBe("org");
    expect(hasSavedAgentsViewMode("comp-a", brokenStorage)).toBe(false);
    expect(loadRunQueueShowHeartbeats(true, brokenStorage)).toBe(true);
  });

  it("remembers Run Queue heartbeats visibility across visits and ignores corrupt data", () => {
    expect(loadRunQueueShowHeartbeats()).toBe(true);
    expect(loadRunQueueShowHeartbeats(false)).toBe(false);

    saveRunQueueShowHeartbeats(false);
    expect(loadRunQueueShowHeartbeats()).toBe(false);

    saveRunQueueShowHeartbeats(true);
    expect(loadRunQueueShowHeartbeats()).toBe(true);

    localStorage.setItem(RUN_QUEUE_SHOW_HEARTBEATS_STORAGE_KEY, "invalid");
    expect(loadRunQueueShowHeartbeats(true)).toBe(true);
    expect(loadRunQueueShowHeartbeats(false)).toBe(false);
  });
});
