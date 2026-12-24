import { describe, expect, it } from "vitest";
import type { Issue } from "@paperclipai/shared";
import type { SavedTasksSearchParams } from "../lib/tasks-view-restore";
import {
  ISSUES_ROW_PRESENTATION,
  ISSUES_TOOLBAR_PRESENTATION,
  buildIssuesSearchUrl,
  buildTasksHydrationParams,
  getNextIssuesPageOffset,
  mergeIssuePagesStable,
  resolveIssuesPresentation,
} from "./Issues";

function createIssue(id: string, title: string): Issue {
  return { id, title } as Issue;
}

describe("buildIssuesSearchUrl", () => {
  it("preserves trailing spaces in the synced search param", () => {
    expect(buildIssuesSearchUrl("http://localhost:3100/issues?q=bug", "bug ")).toBe("/issues?q=bug+");
  });

  it("removes the search param when the input is cleared", () => {
    expect(buildIssuesSearchUrl("http://localhost:3100/issues?q=bug#details", "")).toBe("/issues#details");
  });

  it("returns null when the URL already matches the current search", () => {
    expect(buildIssuesSearchUrl("http://localhost:3100/issues?q=bug+", "bug ")).toBeNull();
  });
});

describe("buildTasksHydrationParams", () => {
  it("fills the missing URL-owned settings from the saved view on a plain revisit", () => {
    const saved: SavedTasksSearchParams = {
      sortField: "updated",
      sortDir: "desc",
      updatedWithin: "7d",
      routineTasksOnly: true,
      q: "bug",
    };
    const next = buildTasksHydrationParams(new URLSearchParams(), saved);
    expect(next?.get("sortField")).toBe("updated");
    expect(next?.get("sortDir")).toBe("desc");
    expect(next?.get("updated")).toBe("7d");
    expect(next?.get("originKind")).toBe("routine_execution");
    expect(next?.get("q")).toBe("bug");
  });

  it("keeps every explicit URL param and fills only the rest", () => {
    const current = new URLSearchParams({ sortField: "created", q: "x" });
    const saved: SavedTasksSearchParams = {
      sortField: "updated",
      sortDir: "desc",
      updatedWithin: "7d",
      routineTasksOnly: true,
      q: "bug",
    };
    const next = buildTasksHydrationParams(current, saved);
    expect(next?.get("sortField")).toBe("created");
    expect(next?.get("q")).toBe("x");
    expect(next?.get("updated")).toBe("7d");
    expect(next?.get("originKind")).toBe("routine_execution");
  });

  it("returns null when the URL already carries all four URL-owned settings", () => {
    const current = new URLSearchParams({
      sortField: "updated",
      updated: "7d",
      originKind: "routine_execution",
      q: "bug",
    });
    expect(buildTasksHydrationParams(current, { sortField: "created" })).toBeNull();
  });

  it("returns null when the saved view adds nothing, so no URL write is needed", () => {
    expect(buildTasksHydrationParams(new URLSearchParams(), {})).toBeNull();
    expect(buildTasksHydrationParams(new URLSearchParams({ q: "bug" }), { q: "  " })).toBeNull();
  });

  it("fills custom-range days only when the effective window is custom", () => {
    // The explicit window wins and the saved custom days must not leak in;
    // the restore changes nothing, so the URL is left untouched.
    const explicitWindow = buildTasksHydrationParams(
      new URLSearchParams({ updated: "7d" }),
      { updatedWithin: "custom", updatedFrom: "2026-01-01", updatedTo: "2026-01-31" },
    );
    expect(explicitWindow).toBeNull();

    const savedCustomWindow = buildTasksHydrationParams(new URLSearchParams(), {
      updatedWithin: "custom",
      updatedFrom: "2026-01-01",
      updatedTo: "2026-01-31",
    });
    expect(savedCustomWindow?.get("updated")).toBe("custom");
    expect(savedCustomWindow?.get("updatedFrom")).toBe("2026-01-01");
    expect(savedCustomWindow?.get("updatedTo")).toBe("2026-01-31");
  });

  it("preserves unrelated params while hydrating", () => {
    const current = new URLSearchParams({ view: "mine", assignee: "agent-1" });
    const next = buildTasksHydrationParams(current, { sortField: "updated" });
    expect(next?.get("view")).toBe("mine");
    expect(next?.get("assignee")).toBe("agent-1");
    expect(next?.get("sortField")).toBe("updated");
  });
});

describe("issues page pagination helpers", () => {
  it("opts the Tasks route into the canonical shared task-row presentation", () => {
    expect(ISSUES_ROW_PRESENTATION).toBe("task");
  });

  it("opts the Tasks route into the shared collection toolbar", () => {
    expect(ISSUES_TOOLBAR_PRESENTATION).toBe("collection");
  });

  it("restores the retained legacy list and toolbar when Streamlined UI is off", () => {
    expect(resolveIssuesPresentation(false)).toEqual({
      rowPresentation: "legacy",
      toolbarPresentation: "legacy",
    });
    expect(resolveIssuesPresentation(true)).toEqual({
      rowPresentation: "task",
      toolbarPresentation: "collection",
    });
  });

  it("advances to the next offset when the current page is full", () => {
    expect(getNextIssuesPageOffset(100, 0)).toBe(100);
    expect(getNextIssuesPageOffset(100, 100)).toBe(200);
    expect(getNextIssuesPageOffset(1000, 2000, 1000)).toBe(3000);
  });

  it("stops requesting issue pages when the current page is partial", () => {
    expect(getNextIssuesPageOffset(99, 0)).toBeUndefined();
    expect(getNextIssuesPageOffset(999, 2000, 1000)).toBeUndefined();
  });

  it("dedupes overlapping pages without moving the original issue position", () => {
    const first = createIssue("issue-1", "Original first");
    const second = createIssue("issue-2", "Second");
    const duplicateFirst = createIssue("issue-1", "Duplicate first");
    const third = createIssue("issue-3", "Third");

    expect(mergeIssuePagesStable([[first, second], [duplicateFirst, third]])).toEqual([
      first,
      second,
      third,
    ]);
  });
});
