// fork 31erGER: restore the URL-owned Tasks view settings (sort, Updated
// filter, routines-only, search) after leaving and re-entering /issues.
import {
  TASK_COLLECTION_PREFERENCES_VERSION,
  taskCollectionPreferencesStorageKey,
} from "./task-collection-preferences";
import { ISSUE_SORT_FIELDS, type IssueSortField } from "./issue-sort";
import { normalizeIssueFilterState, type IssueUpdatedWithin } from "./issue-filters";

/** The collectionKey of the organization Tasks view envelope. */
export const ISSUES_VIEW_COLLECTION_KEY = "paperclip:issues-view";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The URL-owned Tasks view settings that should survive a plain revisit. */
export type SavedTasksView = {
  sortField?: IssueSortField;
  sortDir?: "asc" | "desc";
  updatedWithin?: IssueUpdatedWithin;
  updatedFrom?: string;
  updatedTo?: string;
  routineTasksOnly?: boolean;
};

export type SavedTasksSearchParams = SavedTasksView & {
  /** Last search query for the company (dedicated storage key). */
  q?: string;
};

function browserStorage(): StorageLike | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage;
}

/**
 * Read the URL-owned Tasks settings from the company's `paperclip:issues-view`
 * envelope. Invalid values are dropped; a missing, foreign, or corrupt
 * envelope degrades to an empty record.
 */
export function loadSavedTasksView(
  companyId: string,
  storage: StorageLike | null = browserStorage(),
): SavedTasksView {
  if (!storage) return {};
  let envelope: unknown = null;
  try {
    const raw = storage.getItem(taskCollectionPreferencesStorageKey({
      companyId,
      collectionKey: ISSUES_VIEW_COLLECTION_KEY,
    }));
    envelope = raw == null ? null : JSON.parse(raw);
  } catch {
    return {};
  }
  if (!envelope || typeof envelope !== "object") return {};
  const candidate = envelope as Record<string, unknown>;
  if (candidate.version !== TASK_COLLECTION_PREFERENCES_VERSION) return {};
  if (candidate.companyId !== companyId) return {};
  if (candidate.collectionKey !== ISSUES_VIEW_COLLECTION_KEY) return {};
  if (!candidate.viewState || typeof candidate.viewState !== "object") return {};

  const state = candidate.viewState as Record<string, unknown>;
  const saved: SavedTasksView = {};
  const sortField = typeof state.sortField === "string"
    && ISSUE_SORT_FIELDS.includes(state.sortField as IssueSortField)
    ? state.sortField as IssueSortField
    : undefined;
  if (sortField) {
    saved.sortField = sortField;
    if (state.sortDir === "asc" || state.sortDir === "desc") saved.sortDir = state.sortDir;
  }

  // Reuse the Updated filter normalization: an invalid window or an impossible
  // day comes back null, and only a custom range keeps its days.
  const updated = normalizeIssueFilterState(state);
  if (updated.updatedWithin) saved.updatedWithin = updated.updatedWithin;
  if (updated.updatedWithin === "custom") {
    if (updated.updatedFrom) saved.updatedFrom = updated.updatedFrom;
    if (updated.updatedTo) saved.updatedTo = updated.updatedTo;
  }
  if (state.routineTasksOnly === true) saved.routineTasksOnly = true;
  return saved;
}

/**
 * Fill only the missing `sortField`/`sortDir`/`updated`/`updatedFrom`/
 * `updatedTo`/`originKind`/`q` params from the saved view. Every explicit URL
 * value wins, so this is safe to call on first mount only.
 */
export function restoreTasksSearchParams(
  params: URLSearchParams,
  saved: SavedTasksSearchParams,
): void {
  if (saved.sortField && params.get("sortField") == null) params.set("sortField", saved.sortField);
  if (saved.sortDir && params.get("sortDir") == null) params.set("sortDir", saved.sortDir);
  if (saved.updatedWithin && params.get("updated") == null) params.set("updated", saved.updatedWithin);
  // Custom-range days only make sense when the effective window is custom,
  // whether the URL states it explicitly or it was restored from the save.
  const effectiveWithin = params.get("updated") ?? saved.updatedWithin;
  if (effectiveWithin === "custom") {
    if (saved.updatedFrom && params.get("updatedFrom") == null) params.set("updatedFrom", saved.updatedFrom);
    if (saved.updatedTo && params.get("updatedTo") == null) params.set("updatedTo", saved.updatedTo);
  }
  if (saved.routineTasksOnly && params.get("originKind") == null) params.set("originKind", "routine_execution");
  const q = saved.q?.trim();
  if (q && params.get("q") == null) params.set("q", q);
}

/** Dedicated per-company key for the last Tasks search query. */
export function tasksSearchStorageKey(companyId: string): string {
  return `paperclip:issues-view-search:${encodeURIComponent(companyId)}`;
}

export function loadTasksSearch(
  companyId: string,
  storage: StorageLike | null = browserStorage(),
): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(tasksSearchStorageKey(companyId));
    if (raw == null) return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

/** Persist the search query; an empty (or whitespace-only) query removes it. */
export function saveTasksSearch(
  companyId: string,
  q: string,
  storage: StorageLike | null = browserStorage(),
): void {
  if (!storage) return;
  const key = tasksSearchStorageKey(companyId);
  try {
    const trimmed = q.trim();
    if (trimmed.length > 0) storage.setItem(key, trimmed);
    else storage.removeItem(key);
  } catch {
    // Search memory is an enhancement; storage denial must not break the page.
  }
}
