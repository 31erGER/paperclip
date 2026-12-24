const IGNORED_DIRECTORY_NAMES = new Set([
  "__tests__",
  "_tests",
  "test",
  "tests",
  // fork 31erGER: Storybook fixtures and build/cache outputs contain hundreds
  // of files that never participate in the live UI bundle and exhaust Linux's
  // default fs.inotify.max_user_instances (128) under Vite 8 / chokidar 5.
  "storybook",
  "coverage",
  ".vite",
]);

const TEST_FILE_BASENAME_RE = /\.(test|spec)\.[^/]+$/i;

export function shouldIgnoreUiDevWatchPath(watchedPath: string): boolean {
  const normalizedPath = String(watchedPath).replaceAll("\\", "/");
  if (normalizedPath.length === 0) return false;

  const segments = normalizedPath.split("/");
  const basename = segments.at(-1) ?? normalizedPath;

  return segments.some((segment) => IGNORED_DIRECTORY_NAMES.has(segment))
    || TEST_FILE_BASENAME_RE.test(basename);
}

export function createUiDevWatchOptions(
  currentWorkingDirectory: string,
  env: Record<string, string | undefined> = process.env,
) {
  // fork 31erGER: non-watch local-harness runs (`./paperclip-local.sh start`)
  // disable Vite file watching (`watch: null`) so chokidar creates 0 inotify
  // instances; `poll` falls back to stat polling on low-inotify Linux hosts.
  const watchMode = env.PAPERCLIP_UI_DEV_WATCH?.trim().toLowerCase();
  if (watchMode === "false" || watchMode === "0" || watchMode === "off" || watchMode === "none") {
    return null;
  }

  return {
    ignored: shouldIgnoreUiDevWatchPath,
    // WSL2 /mnt/ drives don't support inotify — fall back to polling so HMR works.
    ...(currentWorkingDirectory.startsWith("/mnt/") || watchMode === "poll" || watchMode === "polling"
      ? { usePolling: true, interval: 1000 }
      : {}),
  };
}
