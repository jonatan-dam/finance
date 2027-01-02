// T208 entry file of the tables command: what main.ts exports, imports and uses (src/tables-command/SPEC.md § Imports and
// disk, § Entry file; criterion TE1). That every other file still meets WT1, and that index.ts exports no new name, is in
// tables-command.exports.test.ts. The package.json part of TE1 is not a test: no change in src/ could make one fail.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAIN } from "../../tests/helpers/tables-entry.js";

/** The text of main.ts; fails while there is no such file. */
function mainText(): string {
  const found = moduleSources("tables-command").find(({ file }) => file === MAIN);
  if (found === undefined) throw new Error(`not implemented: ${MAIN} does not exist`);
  return found.text;
}
const parse = (text: string) => ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true);

/** Each static import of values as "<module>: <name>"; "*" for any form without a list of names. */
function importedValues(text: string): string[] {
  return parse(text).statements.flatMap((s): string[] => {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) return [];
    const from = s.moduleSpecifier.text;
    if (s.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword) return [];
    const list = s.importClause?.namedBindings;
    if (s.importClause?.name !== undefined || list === undefined || !ts.isNamedImports(list))
      return [`${from}: *`];
    return list.elements.flatMap((e) =>
      e.isTypeOnly ? [] : [`${from}: ${(e.propertyName ?? e.name).text}`],
    );
  });
}

describe("TE1 the entry file main.ts", () => {
  it("exists and exports nothing", () => {
    const exported = parse(mainText()).statements.filter(
      (s) =>
        ts.isExportAssignment(s) ||
        ts.isExportDeclaration(s) ||
        (ts.canHaveModifiers(s) &&
          (ts.getModifiers(s) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)),
    );
    expect(exported.map((s) => s.getText())).toEqual([]);
  });

  it("imports exactly `registerHooks` and `join`, each from its built-in", () => {
    expect(importedValues(mainText()).sort()).toEqual([
      "node:module: registerHooks",
      "node:path: join",
    ]);
  });

  it("of the app it loads only this module's index file, and that not statically", () => {
    const text = mainText();
    const dynamic = [...stripComments(text).matchAll(/\bimport\s*\(\s*["'`]([^"'`]+)["'`]/g)];
    expect(dynamic.map(([, specifier]) => specifier)).toEqual(["./index.js"]);
    // A static import of types alone is no load. Any other module would be here too.
    const others = importSpecifiers(text).filter((specifier) => !specifier.startsWith("node:"));
    expect([...new Set(others)]).toEqual(["./index.js"]);
    expect(hasComputedImport(text)).toBe(false);
  });

  it("calls no `fetch` itself, and uses no timer, no clock, no console and no built-in without an import", () => {
    const code = stripComments(mainText());
    expect(code).not.toMatch(
      /\bfetch\s*\(|\bset(?:Timeout|Interval|Immediate)\b|\bAbortSignal\b|\bWebSocket\b/,
    );
    expect(code).not.toMatch(
      /\bDate\b|\bperformance\b|\bTemporal\b|\bhrtime\b|\bconsole\b|\bgetBuiltinModule\b/,
    );
  });

  it("is imported by no file of src, tests or scripts", () => {
    mainText();
    const files = ["src", "tests", "scripts"].flatMap((dir) =>
      readdirSync(repoPath(dir), { recursive: true, encoding: "utf8" })
        .filter((name) => /\.[cm]?[jt]s$/.test(name))
        .map((name) => `${dir}/${name}`),
    );
    expect(files).toContain(MAIN);
    const importers = files.filter((file) =>
      importSpecifiers(readFileSync(repoPath(file), "utf8")).some(
        (specifier) =>
          specifier.startsWith(".") &&
          join(dirname(file), specifier).replace(/\.[jt]s$/, "") === MAIN.replace(/\.ts$/, ""),
      ),
    );
    expect(importers).toEqual([]);
  });
});
