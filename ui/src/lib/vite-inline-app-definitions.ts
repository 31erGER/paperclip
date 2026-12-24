import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const APP_DEFINITIONS_GENERATED_RE = /(?:^|\/)packages\/shared\/src\/app-definitions\.generated\.ts$/;
const JSON_IMPORT_RE = /^import\s+([A-Za-z0-9_$]+)\s+from\s+["'](\.\/app-definitions\/[^"']+\.json)["'](?:\s+with\s*\{\s*type:\s*["']json["']\s*\})?;?$/;
const TYPE_IMPORT_RE = /^import\s+type\s+/;
const EXPORT_ARRAY_RE = /^export\s+const\s+APP_DEFINITIONS\s*=\s*\[([^\]]*)\](?:\s+as\s+[^;]+)?;?$/;

/**
 * Inlines `packages/shared/src/app-definitions.generated.ts` into a single ESM
 * module during `vite` dev/middleware serving (fork 31erGER).
 *
 * Without this, Vite serves 330+ individual `/@fs/.../app-definitions/*.json`
 * requests per page load. Privacy/ad-block extensions (uBlock Origin, etc.)
 * cancel filenames such as `plausible.json`, `new-relic.json`, and
 * `rollbar.json`, which aborts the entire `/src/main.tsx` ES module graph and
 * leaves the board unreachable in the browser.
 */
export function buildInlinedAppDefinitionsModule(
  filePath: string,
  source: string,
  readJsonFile: (absolutePath: string) => string = (target) => fs.readFileSync(target, "utf8"),
): string | null {
  const dir = path.dirname(filePath);
  const importsByIdent = new Map<string, string>();
  let exportedIdents: string[] | null = null;

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//") || TYPE_IMPORT_RE.test(line)) continue;

    const importMatch = JSON_IMPORT_RE.exec(line);
    if (importMatch) {
      importsByIdent.set(importMatch[1]!, importMatch[2]!);
      continue;
    }

    const exportMatch = EXPORT_ARRAY_RE.exec(line);
    if (exportMatch) {
      if (exportedIdents !== null) return null;
      exportedIdents = exportMatch[1]!
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);
      continue;
    }

    // Unknown syntax in future upstream update: fall back to Vite's normal loader.
    return null;
  }

  if (!exportedIdents || exportedIdents.length === 0) return null;

  const definitions: unknown[] = [];
  for (const ident of exportedIdents) {
    const relPath = importsByIdent.get(ident);
    if (!relPath) return null;
    const jsonText = readJsonFile(path.resolve(dir, relPath));
    definitions.push(JSON.parse(jsonText));
  }

  return `export const APP_DEFINITIONS = JSON.parse(${JSON.stringify(JSON.stringify(definitions))});\n`;
}

export function inlineAppDefinitionsPlugin(): Plugin {
  return {
    name: "paperclip-inline-app-definitions",
    apply: "serve",
    enforce: "pre",
    load(id) {
      const cleanId = id.split("?")[0] ?? "";
      const normalized = cleanId.replaceAll("\\", "/");
      if (!APP_DEFINITIONS_GENERATED_RE.test(normalized)) return null;
      try {
        const source = fs.readFileSync(cleanId, "utf8");
        return buildInlinedAppDefinitionsModule(cleanId, source);
      } catch {
        return null;
      }
    },
  };
}
