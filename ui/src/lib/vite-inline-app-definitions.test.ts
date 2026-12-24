// fork 31erGER: tests for Vite dev-mode inlining of app-definitions.generated.ts
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildInlinedAppDefinitionsModule } from "./vite-inline-app-definitions";

describe("buildInlinedAppDefinitionsModule", () => {
  it("inlines JSON app definitions so dev mode emits zero /app-definitions/*.json requests", () => {
    const source = [
      'import a0 from "./app-definitions/plausible.json" with { type: "json" };',
      'import a1 from "./app-definitions/new-relic.json" with { type: "json" };',
      'import type { AppDefinition } from "./types/app-definition.js";',
      "export const APP_DEFINITIONS=[a0,a1] as AppDefinition[];",
    ].join("\n");

    const files = new Map<string, string>([
      [path.resolve("/repo/packages/shared/src", "./app-definitions/plausible.json"), JSON.stringify({ slug: "plausible", name: "Plausible" })],
      [path.resolve("/repo/packages/shared/src", "./app-definitions/new-relic.json"), JSON.stringify({ slug: "new-relic", name: "New Relic" })],
    ]);

    const output = buildInlinedAppDefinitionsModule(
      "/repo/packages/shared/src/app-definitions.generated.ts",
      source,
      (target) => files.get(target) ?? "",
    );

    expect(output).not.toBeNull();
    expect(output).not.toContain("import ");
    expect(output).toContain("export const APP_DEFINITIONS = JSON.parse(");
    const parsed = new Function(`${output!.replace("export const APP_DEFINITIONS =", "return")}`)() as Array<{ slug: string }>;
    expect(parsed.map((d) => d.slug)).toEqual(["plausible", "new-relic"]);
  });

  it("falls back safely (returns null) if an unexpected statement appears", () => {
    const source = [
      'import a0 from "./app-definitions/plausible.json" with { type: "json" };',
      "export const EXTRA = 123;",
      "export const APP_DEFINITIONS=[a0];",
    ].join("\n");

    expect(
      buildInlinedAppDefinitionsModule(
        "/repo/packages/shared/src/app-definitions.generated.ts",
        source,
        () => "{}",
      ),
    ).toBeNull();
  });
});
