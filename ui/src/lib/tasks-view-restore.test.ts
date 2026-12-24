import { describe, expect, it } from "vitest";
import {
  TASK_COLLECTION_PREFERENCES_VERSION,
  saveTaskCollectionPreferences,
  taskCollectionPreferencesStorageKey,
} from "./task-collection-preferences";
import {
  ISSUES_VIEW_COLLECTION_KEY,
  loadSavedTasksView,
  loadTasksSearch,
  restoreTasksSearchParams,
  saveTasksSearch,
  tasksSearchStorageKey,
} from "./tasks-view-restore";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
  removeItem(key: string) { this.values.delete(key); }
}

type TestColumn = "status" | "id";

function writeIssuesViewEnvelope(
  storage: MemoryStorage,
  companyId: string,
  viewState: Record<string, unknown>,
): void {
  saveTaskCollectionPreferences<Record<string, unknown>, TestColumn>(
    { companyId, collectionKey: ISSUES_VIEW_COLLECTION_KEY },
    { viewState, columns: ["status", "id"] },
    storage,
  );
}

function writeRawEnvelope(
  storage: MemoryStorage,
  companyId: string,
  mutate: (envelope: Record<string, unknown>) => void,
): void {
  const envelope: Record<string, unknown> = {
    version: TASK_COLLECTION_PREFERENCES_VERSION,
    companyId,
    collectionKey: ISSUES_VIEW_COLLECTION_KEY,
    viewState: { sortField: "updated", sortDir: "desc" },
    columns: ["status"],
  };
  mutate(envelope);
  storage.setItem(taskCollectionPreferencesStorageKey({ companyId, collectionKey: ISSUES_VIEW_COLLECTION_KEY }), JSON.stringify(envelope));
}

describe("loadSavedTasksView", () => {
  it("reads the URL-owned settings from the issues-view envelope", () => {
    const storage = new MemoryStorage();
    writeIssuesViewEnvelope(storage, "company-a", {
      sortField: "created",
      sortDir: "asc",
      updatedWithin: "7d",
      routineTasksOnly: true,
      statuses: ["in_progress"],
    });

    expect(loadSavedTasksView("company-a", storage)).toEqual({
      sortField: "created",
      sortDir: "asc",
      updatedWithin: "7d",
      routineTasksOnly: true,
    });
  });

  it("surfaces a custom Updated range together with its days", () => {
    const storage = new MemoryStorage();
    writeIssuesViewEnvelope(storage, "company-a", {
      updatedWithin: "custom",
      updatedFrom: "2026-01-01",
      updatedTo: "2026-01-31",
    });

    expect(loadSavedTasksView("company-a", storage)).toEqual({
      updatedWithin: "custom",
      updatedFrom: "2026-01-01",
      updatedTo: "2026-01-31",
    });
  });

  it("drops custom-range days that are not valid local dates", () => {
    const storage = new MemoryStorage();
    writeIssuesViewEnvelope(storage, "company-a", {
      updatedWithin: "custom",
      updatedFrom: "2026-01-01",
      updatedTo: "2026-02-31",
    });

    expect(loadSavedTasksView("company-a", storage)).toEqual({
      updatedWithin: "custom",
      updatedFrom: "2026-01-01",
    });

    storage.setItem(
      taskCollectionPreferencesStorageKey({ companyId: "company-a", collectionKey: ISSUES_VIEW_COLLECTION_KEY }),
      JSON.stringify({
        version: TASK_COLLECTION_PREFERENCES_VERSION,
        companyId: "company-a",
        collectionKey: ISSUES_VIEW_COLLECTION_KEY,
        viewState: { updatedWithin: "custom", updatedFrom: "01/02/2026" },
        columns: ["status"],
      }),
    );
    expect(loadSavedTasksView("company-a", storage)).toEqual({ updatedWithin: "custom" });
  });

  it("returns an empty record for other companies", () => {
    const storage = new MemoryStorage();
    writeIssuesViewEnvelope(storage, "company-a", { sortField: "created", sortDir: "asc" });

    expect(loadSavedTasksView("company-b", storage)).toEqual({});
  });

  it("returns an empty record for wrong versions or other collections", () => {
    const storage = new MemoryStorage();
    writeRawEnvelope(storage, "company-a", (envelope) => {
      envelope.version = 99;
    });
    expect(loadSavedTasksView("company-a", storage)).toEqual({});

    writeRawEnvelope(storage, "company-a", (envelope) => {
      envelope.collectionKey = "paperclip:other-view";
    });
    expect(loadSavedTasksView("company-a", storage)).toEqual({});
  });

  it("drops an invalid sort field together with its direction", () => {
    const storage = new MemoryStorage();
    writeIssuesViewEnvelope(storage, "company-a", { sortField: "bogus", sortDir: "asc" });

    expect(loadSavedTasksView("company-a", storage)).toEqual({});
  });

  it("keeps a valid sort field when the saved direction is invalid", () => {
    const storage = new MemoryStorage();
    writeIssuesViewEnvelope(storage, "company-a", { sortField: "created", sortDir: "up" });

    expect(loadSavedTasksView("company-a", storage)).toEqual({ sortField: "created" });
  });

  it("drops an invalid Updated window", () => {
    const storage = new MemoryStorage();
    writeIssuesViewEnvelope(storage, "company-a", { updatedWithin: "99d" });

    expect(loadSavedTasksView("company-a", storage)).toEqual({});
  });

  it("keeps routineTasksOnly only when it is exactly true", () => {
    const storage = new MemoryStorage();
    writeIssuesViewEnvelope(storage, "company-a", { routineTasksOnly: "yes" });
    expect(loadSavedTasksView("company-a", storage)).toEqual({});

    writeIssuesViewEnvelope(storage, "company-a", { routineTasksOnly: false });
    expect(loadSavedTasksView("company-a", storage)).toEqual({});

    writeIssuesViewEnvelope(storage, "company-a", { routineTasksOnly: true });
    expect(loadSavedTasksView("company-a", storage)).toEqual({ routineTasksOnly: true });
  });

  it("degrades to an empty record on corrupt JSON, non-object viewState, or null storage", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      taskCollectionPreferencesStorageKey({ companyId: "company-a", collectionKey: ISSUES_VIEW_COLLECTION_KEY }),
      "{not json",
    );
    expect(loadSavedTasksView("company-a", storage)).toEqual({});

    writeRawEnvelope(storage, "company-a", (envelope) => {
      envelope.viewState = "a string";
    });
    expect(loadSavedTasksView("company-a", storage)).toEqual({});

    expect(loadSavedTasksView("company-a", null)).toEqual({});
  });
});

describe("restoreTasksSearchParams", () => {
  it("fills missing params from the saved view", () => {
    const params = new URLSearchParams();
    restoreTasksSearchParams(params, {
      sortField: "created",
      sortDir: "asc",
      updatedWithin: "7d",
      routineTasksOnly: true,
      q: "bug",
    });

    expect(params.toString()).toBe("sortField=created&sortDir=asc&updated=7d&originKind=routine_execution&q=bug");
  });

  it("keeps explicit URL values and fills only the rest", () => {
    const params = new URLSearchParams("sortField=status&q=explicit");
    restoreTasksSearchParams(params, {
      sortField: "created",
      sortDir: "asc",
      updatedWithin: "7d",
      routineTasksOnly: true,
      q: "bug",
    });

    expect(params.get("sortField")).toBe("status");
    expect(params.get("q")).toBe("explicit");
    expect(params.get("sortDir")).toBe("asc");
    expect(params.get("updated")).toBe("7d");
    expect(params.get("originKind")).toBe("routine_execution");
  });

  it("does not restore Updated days for a non-custom window", () => {
    const params = new URLSearchParams();
    restoreTasksSearchParams(params, {
      updatedWithin: "7d",
      updatedFrom: "2026-01-01",
      updatedTo: "2026-01-03",
    });

    expect(params.get("updated")).toBe("7d");
    expect(params.get("updatedFrom")).toBeNull();
    expect(params.get("updatedTo")).toBeNull();
  });

  it("restores Updated days for a custom window", () => {
    const params = new URLSearchParams();
    restoreTasksSearchParams(params, { updatedWithin: "custom", updatedFrom: "2026-01-01" });

    expect(params.get("updated")).toBe("custom");
    expect(params.get("updatedFrom")).toBe("2026-01-01");
    expect(params.get("updatedTo")).toBeNull();
  });

  it("does not mix saved custom days into an explicit non-custom window", () => {
    const params = new URLSearchParams("updated=7d");
    restoreTasksSearchParams(params, {
      updatedWithin: "custom",
      updatedFrom: "2026-01-01",
      updatedTo: "2026-01-03",
    });

    expect(params.get("updated")).toBe("7d");
    expect(params.get("updatedFrom")).toBeNull();
    expect(params.get("updatedTo")).toBeNull();
  });

  it("sets originKind only when the saved view is routines-only", () => {
    const empty = new URLSearchParams();
    restoreTasksSearchParams(empty, {});
    expect(empty.get("originKind")).toBeNull();

    const notRoutine = new URLSearchParams();
    restoreTasksSearchParams(notRoutine, { routineTasksOnly: false });
    expect(notRoutine.get("originKind")).toBeNull();

    const routine = new URLSearchParams();
    restoreTasksSearchParams(routine, { routineTasksOnly: true });
    expect(routine.get("originKind")).toBe("routine_execution");
  });

  it("ignores a blank saved search and leaves unrelated params alone", () => {
    const params = new URLSearchParams("workspace=w-1");
    restoreTasksSearchParams(params, { q: "   ", sortField: "updated" });

    expect(params.get("q")).toBeNull();
    expect(params.get("workspace")).toBe("w-1");
    expect(params.get("sortField")).toBe("updated");
  });

  it("is a no-op for an empty saved view", () => {
    const params = new URLSearchParams("workspace=w-1");
    restoreTasksSearchParams(params, {});

    expect(params.toString()).toBe("workspace=w-1");
  });
});

describe("task search persistence", () => {
  it("round-trips a search query per company", () => {
    const storage = new MemoryStorage();
    saveTasksSearch("company-a", "bug fix", storage);

    expect(loadTasksSearch("company-a", storage)).toBe("bug fix");
    expect(loadTasksSearch("company-b", storage)).toBeNull();
  });

  it("uses the dedicated per-company key and removes it when the search is cleared", () => {
    const storage = new MemoryStorage();
    expect(tasksSearchStorageKey("company-a")).toBe("paperclip:issues-view-search:company-a");

    saveTasksSearch("company-a", "bug", storage);
    expect(storage.getItem(tasksSearchStorageKey("company-a"))).toBe("bug");

    saveTasksSearch("company-a", "   ", storage);
    expect(storage.getItem(tasksSearchStorageKey("company-a"))).toBeNull();
    expect(loadTasksSearch("company-a", storage)).toBeNull();
  });

  it("degrades to null for blank or missing values", () => {
    const storage = new MemoryStorage();
    storage.setItem(tasksSearchStorageKey("company-a"), "   ");

    expect(loadTasksSearch("company-a", storage)).toBeNull();
    expect(loadTasksSearch("company-a", null)).toBeNull();
  });

  it("falls back to browser storage when no storage is passed", () => {
    const companyId = `search-default-${Date.now()}`;
    saveTasksSearch(companyId, "via default");
    expect(loadTasksSearch(companyId)).toBe("via default");
    saveTasksSearch(companyId, "");
    expect(loadTasksSearch(companyId)).toBeNull();
  });
});
