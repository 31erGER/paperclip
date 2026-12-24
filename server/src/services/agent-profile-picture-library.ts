import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, join, resolve, sep } from "node:path";
import type { Db } from "@paperclipai/db";
import { badRequest, notFound, unprocessable } from "../errors.js";
import { instanceSettingsService } from "./instance-settings.js";

/** Source files may be large; the crop editor downscales before upload. */
export const MAX_AGENT_PROFILE_PICTURE_SOURCE_BYTES = 10 * 1024 * 1024;
export const MAX_AGENT_PROFILE_PICTURE_LISTING = 200;

const CONTENT_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export interface AgentProfilePictureFile {
  name: string;
  sizeBytes: number;
  modifiedAt: string;
}

export interface AgentProfilePictureListing {
  configured: boolean;
  dirExists: boolean;
  files: AgentProfilePictureFile[];
}

/** Instance setting wins; the env var is the headless fallback. */
export function resolveAgentProfilePictureDirFromSetting(
  setting: string | null | undefined,
  env: Record<string, string | undefined>,
): string | null {
  const fromSetting = setting?.trim();
  if (fromSetting) return fromSetting;
  const fromEnv = env.PAPERCLIP_AGENT_PFP_DIR?.trim();
  return fromEnv || null;
}

export async function resolveAgentProfilePictureDir(
  db: Db,
  env: Record<string, string | undefined> = process.env,
): Promise<string | null> {
  const settings = await instanceSettingsService(db).get();
  return resolveAgentProfilePictureDirFromSetting(settings.general.agentProfilePictureDir, env);
}

/** Non-recursive, read-only scan of the configured folder. Never throws on a bad path. */
export async function listAgentProfilePictures(dir: string | null): Promise<AgentProfilePictureListing> {
  if (!dir) return { configured: false, dirExists: false, files: [] };
  let entries;
  try {
    const info = await stat(dir);
    if (!info.isDirectory()) return { configured: true, dirExists: false, files: [] };
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return { configured: true, dirExists: false, files: [] };
  }
  const files: AgentProfilePictureFile[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith(".")) continue;
    if (!CONTENT_TYPES[extname(entry.name).toLowerCase()]) continue;
    try {
      const info = await stat(join(dir, entry.name));
      if (!info.isFile()) continue;
      files.push({ name: entry.name, sizeBytes: info.size, modifiedAt: info.mtime.toISOString() });
    } catch {
      // File vanished between scan and stat; skip it.
    }
  }
  files.sort((a, b) => a.name.localeCompare(b.name));
  return { configured: true, dirExists: true, files: files.slice(0, MAX_AGENT_PROFILE_PICTURE_LISTING) };
}

/** Basename-only, extension-allowlisted, realpath-containment-checked read. */
export async function readAgentProfilePicture(
  dir: string | null,
  name: string,
): Promise<{ body: Buffer; contentType: string }> {
  if (!dir) throw notFound("No agent profile picture folder is configured");
  if (!name || name !== name.trim() || name.includes("/") || name.includes("\\") || name.includes("\0")
    || name === "." || name === ".." || isAbsolute(name)) {
    throw badRequest("Invalid profile picture name");
  }
  const contentType = CONTENT_TYPES[extname(name).toLowerCase()];
  if (!contentType) throw badRequest("Use a PNG, JPEG, or WebP image");
  const candidate = resolve(join(dir, name));
  if (!candidate.startsWith(resolve(dir) + sep)) throw badRequest("Invalid profile picture name");
  let realDir: string;
  let realFile: string;
  try {
    realDir = await realpath(dir);
    realFile = await realpath(candidate);
  } catch {
    throw notFound("Profile picture not found");
  }
  if (!realFile.startsWith(realDir + sep)) throw badRequest("Profile picture is outside the configured folder");
  const info = await stat(realFile).catch(() => { throw notFound("Profile picture not found"); });
  if (!info.isFile()) throw notFound("Profile picture not found");
  if (info.size > MAX_AGENT_PROFILE_PICTURE_SOURCE_BYTES) {
    throw unprocessable("Profile picture exceeds the 10 MiB source limit");
  }
  return { body: await readFile(realFile), contentType };
}