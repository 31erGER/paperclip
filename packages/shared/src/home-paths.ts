import fs from "node:fs"; // fork 31erGER
import os from "node:os";
import path from "node:path";

export const DEFAULT_PAPERCLIP_INSTANCE_ID = "default";
export const PAPERCLIP_CONFIG_BASENAME = "config.json";
export const PAPERCLIP_ENV_FILENAME = ".env";

const PATH_SEGMENT_RE = /^[a-zA-Z0-9_-]+$/;

export function expandHomePrefix(value: string): string {
  if (value === "~") return os.homedir();
  if (value.startsWith("~/")) return path.resolve(os.homedir(), value.slice(2));
  return value;
}

export function resolvePaperclipHomeDir(homeOverride?: string): string {
  const raw = homeOverride?.trim() || process.env.PAPERCLIP_HOME?.trim();
  if (raw) return path.resolve(expandHomePrefix(raw));
  return path.resolve(os.homedir(), ".paperclip");
}

export function resolvePaperclipInstanceId(instanceIdOverride?: string): string {
  const raw = instanceIdOverride?.trim() || process.env.PAPERCLIP_INSTANCE_ID?.trim() || DEFAULT_PAPERCLIP_INSTANCE_ID;
  if (!PATH_SEGMENT_RE.test(raw)) {
    throw new Error(`Invalid PAPERCLIP_INSTANCE_ID '${raw}'.`);
  }
  return raw;
}

export function resolvePaperclipInstanceRoot(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolvePaperclipHomeDir(input.homeDir), "instances", resolvePaperclipInstanceId(input.instanceId));
}

export function resolvePaperclipInstanceConfigPath(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolvePaperclipInstanceRoot(input), PAPERCLIP_CONFIG_BASENAME);
}

export function resolvePaperclipConfigPathForInstance(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return resolvePaperclipInstanceConfigPath(input);
}

export function resolvePaperclipEnvPathForConfig(configPath: string): string {
  return path.resolve(path.dirname(configPath), PAPERCLIP_ENV_FILENAME);
}

export function resolveDefaultEmbeddedPostgresDir(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolvePaperclipInstanceRoot(input), "db");
}

export function resolveDefaultLogsDir(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolvePaperclipInstanceRoot(input), "logs");
}

export function resolveDefaultSecretsKeyFilePath(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolvePaperclipInstanceRoot(input), "secrets", "master.key");
}

export function resolveDefaultStorageDir(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolvePaperclipInstanceRoot(input), "data", "storage");
}

export function resolveDefaultBackupDir(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolvePaperclipInstanceRoot(input), "data", "backups");
}

export function resolveHomeAwarePath(value: string): string {
  return path.resolve(expandHomePrefix(value));
}

// fork 31erGER: company-scoped Obsidian-compatible Vault folder.
// Defaults to ~/Documents/Paperclip-Vault/<CompanyName> (override via PAPERCLIP_VAULT_ROOT).
export const VAULT_METADATA_FILENAME = ".paperclip-vault.json";

export function sanitizeVaultCompanyFolderName(
  companyName: string | null | undefined,
): string | null {
  if (!companyName) return null;
  const cleaned = companyName
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/-{2,}/g, "-")
    .replace(/^[.\-\s]+|[.\-\s]+$/g, "")
    .slice(0, 80)
    .replace(/[.\-\s]+$/g, "");
  if (!cleaned || cleaned === "." || cleaned === "..") return null;
  return cleaned;
}

export function resolveVaultRoot(
  input: { homeDir?: string; instanceId?: string } = {},
): string {
  const explicitRoot = process.env.PAPERCLIP_VAULT_ROOT?.trim();
  if (explicitRoot) {
    return path.resolve(expandHomePrefix(explicitRoot));
  }
  const instanceId = resolvePaperclipInstanceId(input.instanceId);
  if (input.homeDir) {
    if (instanceId === DEFAULT_PAPERCLIP_INSTANCE_ID) {
      return path.resolve(resolvePaperclipHomeDir(input.homeDir), "vaults");
    }
    return path.resolve(resolvePaperclipInstanceRoot(input), "vaults");
  }
  if (instanceId === DEFAULT_PAPERCLIP_INSTANCE_ID) {
    return path.resolve(os.homedir(), "Documents", "Paperclip-Vault");
  }
  return path.resolve(resolvePaperclipInstanceRoot(input), "vaults");
}

function readVaultMarkerCompanyId(dirPath: string): string | null {
  try {
    const raw = fs.readFileSync(path.join(dirPath, VAULT_METADATA_FILENAME), "utf8");
    const parsed = JSON.parse(raw) as { companyId?: unknown };
    return typeof parsed.companyId === "string" && parsed.companyId.trim()
      ? parsed.companyId.trim()
      : null;
  } catch {
    return null;
  }
}

export function findExistingCompanyVaultDir(
  vaultRoot: string,
  companyId: string,
): string | null {
  const trimmed = companyId.trim();
  if (!trimmed || !PATH_SEGMENT_RE.test(trimmed)) return null;
  try {
    const entries = fs.readdirSync(vaultRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const candidate = path.join(vaultRoot, entry.name);
      if (readVaultMarkerCompanyId(candidate) === trimmed) {
        return candidate;
      }
    }
    const legacyDir = path.join(vaultRoot, trimmed);
    if (fs.existsSync(legacyDir) && fs.statSync(legacyDir).isDirectory()) {
      return legacyDir;
    }
  } catch {
    // vaultRoot does not exist yet
  }
  return null;
}

export function resolveCompanyVaultDir(
  companyId: string,
  input: { homeDir?: string; instanceId?: string; companyName?: string | null } = {},
): string {
  const trimmed = companyId.trim();
  if (!trimmed || !PATH_SEGMENT_RE.test(trimmed)) {
    throw new Error(`Invalid company id for vault path '${companyId}'.`);
  }
  const vaultRoot = resolveVaultRoot(input);
  const safeName = sanitizeVaultCompanyFolderName(input.companyName);
  if (safeName) {
    const namedDir = path.resolve(vaultRoot, safeName);
    if (!fs.existsSync(namedDir)) {
      return namedDir;
    }
    const ownerId = readVaultMarkerCompanyId(namedDir);
    if (!ownerId || ownerId === trimmed) {
      return namedDir;
    }
    return path.resolve(vaultRoot, `${safeName}-${trimmed.slice(0, 8)}`);
  }
  const existing = findExistingCompanyVaultDir(vaultRoot, trimmed);
  if (existing) {
    return existing;
  }
  return path.resolve(vaultRoot, trimmed);
}
