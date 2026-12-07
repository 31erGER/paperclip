// fork 31erGER: persist panel layout/view preferences in localStorage so Paperclip
// remembers Tasks row vs kanban ("list" | "board"), Agents row vs organigram
// canvas ("list" | "org"), and Run Queue heartbeats visibility across navigation,
// reloads, and company switches.

export type TaskLayoutMode = "list" | "board";
export type AgentsViewMode = "list" | "org";

type ViewStorage = Pick<Storage, "getItem" | "setItem">;

const LAST_SCOPE = "__last__";

function browserStorage(): ViewStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function taskLayoutStorageKey(companyId: string | null | undefined): string {
  const scope = companyId && companyId.trim() ? companyId.trim() : LAST_SCOPE;
  return `paperclip:tasks-layout:v1:${encodeURIComponent(scope)}`;
}

export function agentsViewStorageKey(companyId: string | null | undefined): string {
  const scope = companyId && companyId.trim() ? companyId.trim() : LAST_SCOPE;
  return `paperclip:agents-view:v1:${encodeURIComponent(scope)}`;
}

function readValidValue<T extends string>(
  storage: ViewStorage | null,
  key: string,
  allowed: readonly T[],
): T | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (raw && (allowed as readonly string[]).includes(raw)) {
      return raw as T;
    }
    return null;
  } catch {
    return null;
  }
}

export function loadTaskLayoutMode(
  companyId: string | null | undefined,
  fallback: TaskLayoutMode = "list",
  storage: ViewStorage | null = browserStorage(),
): TaskLayoutMode {
  const allowed: readonly TaskLayoutMode[] = ["list", "board"];
  if (companyId) {
    const scoped = readValidValue(storage, taskLayoutStorageKey(companyId), allowed);
    if (scoped) return scoped;
  }
  return readValidValue(storage, taskLayoutStorageKey(null), allowed) ?? fallback;
}

export function saveTaskLayoutMode(
  companyId: string | null | undefined,
  mode: TaskLayoutMode,
  storage: ViewStorage | null = browserStorage(),
): void {
  if (!storage) return;
  try {
    if (companyId) {
      storage.setItem(taskLayoutStorageKey(companyId), mode);
    }
    storage.setItem(taskLayoutStorageKey(null), mode);
  } catch {
    // Storage denial must not block switching the active layout.
  }
}

export function hasSavedAgentsViewMode(
  companyId: string | null | undefined,
  storage: ViewStorage | null = browserStorage(),
): boolean {
  const allowed: readonly AgentsViewMode[] = ["list", "org"];
  if (companyId && readValidValue(storage, agentsViewStorageKey(companyId), allowed)) {
    return true;
  }
  return readValidValue(storage, agentsViewStorageKey(null), allowed) !== null;
}

export function loadAgentsViewMode(
  companyId: string | null | undefined,
  fallback: AgentsViewMode = "list",
  storage: ViewStorage | null = browserStorage(),
): AgentsViewMode {
  const allowed: readonly AgentsViewMode[] = ["list", "org"];
  if (companyId) {
    const scoped = readValidValue(storage, agentsViewStorageKey(companyId), allowed);
    if (scoped) return scoped;
  }
  return readValidValue(storage, agentsViewStorageKey(null), allowed) ?? fallback;
}

export function saveAgentsViewMode(
  companyId: string | null | undefined,
  mode: AgentsViewMode,
  storage: ViewStorage | null = browserStorage(),
): void {
  if (!storage) return;
  try {
    if (companyId) {
      storage.setItem(agentsViewStorageKey(companyId), mode);
    }
    storage.setItem(agentsViewStorageKey(null), mode);
  } catch {
    // Storage denial must not block switching the active view.
  }
}

// fork 31erGER: persist Run Queue heartbeats visibility (instance-wide preference).
export const RUN_QUEUE_SHOW_HEARTBEATS_STORAGE_KEY =
  "paperclip:run-queue-show-heartbeats:v1";

export function loadRunQueueShowHeartbeats(
  fallback = true,
  storage: ViewStorage | null = browserStorage(),
): boolean {
  const stored = readValidValue(
    storage,
    RUN_QUEUE_SHOW_HEARTBEATS_STORAGE_KEY,
    ["true", "false"],
  );
  if (stored === "true") return true;
  if (stored === "false") return false;
  return fallback;
}

export function saveRunQueueShowHeartbeats(
  showHeartbeats: boolean,
  storage: ViewStorage | null = browserStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      RUN_QUEUE_SHOW_HEARTBEATS_STORAGE_KEY,
      showHeartbeats ? "true" : "false",
    );
  } catch {
    // Storage denial must not block toggling heartbeats visibility.
  }
}
