// T159 tables command: exports and imports (src/tables-command/SPEC.md § Public API, § Imports and disk; criterion WT1).
// Checked over the module's source files, tests and the entry file main.ts excluded: what main.ts may import and use is in
// entry.imports.test.ts (T208, criterion TE1). "No new dependency" is not a test here: no change in src/ could
// make it fail. The dependencies are pinned by B15 (src/actual-sync/create-client.dependency.test.ts). That the global
// `fetch` is not passed on either is in run.wiring.test.ts.
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
import type { FetchLike } from "../store/index.js";
import * as tablesCommand from "./index.js";
import type { TablesCommandIo } from "./index.js";

const sources = moduleSources("tables-command").filter(
  ({ file }) => file !== "src/tables-command/main.ts",
);
const files = sources.map(({ file }) => file);
const parse = (text: string) => ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true);

/** Every name that a source file exports, types too. `export *` and a default export count as "*". */
function exportedNames(text: string): string[] {
  return parse(text).statements.flatMap((s): string[] => {
    if (ts.isExportAssignment(s)) return ["*"];
    if (ts.isExportDeclaration(s))
      return s.exportClause !== undefined && ts.isNamedExports(s.exportClause)
        ? s.exportClause.elements.map((e) => e.name.text)
        : ["*"];
    const exported =
      ts.canHaveModifiers(s) &&
      (ts.getModifiers(s) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!exported) return [];
    if (ts.isVariableStatement(s))
      return s.declarationList.declarations.map((d) => d.name.getText());
    return [(s as unknown as ts.DeclarationStatement).name?.getText() ?? "*"];
  });
}

/** The values, not the types, that a source file takes from `from`; "*" for any form without a list of names. */
function valuesFrom(text: string, from: string): string[] {
  return parse(text).statements.flatMap((s): string[] => {
    if (!ts.isImportDeclaration(s) && !ts.isExportDeclaration(s)) return [];
    const specifier = s.moduleSpecifier;
    if (specifier === undefined || !ts.isStringLiteral(specifier) || specifier.text !== from)
      return [];
    const typesOnly = ts.isImportDeclaration(s)
      ? s.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
      : s.isTypeOnly;
    if (typesOnly) return [];
    const list = ts.isImportDeclaration(s) ? s.importClause?.namedBindings : s.exportClause;
    if (list === undefined || !(ts.isNamedImports(list) || ts.isNamedExports(list))) return ["*"];
    return list.elements.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text);
  });
}

describe("WT1 exports", () => {
  it("index.ts exports exactly runTablesCommand and the type TablesCommandIo", () => {
    expect(Object.keys(tablesCommand)).toEqual(["runTablesCommand"]);
    const text = sources.find(({ file }) => file === "src/tables-command/index.ts")?.text ?? "";
    expect(exportedNames(text).sort()).toEqual(["TablesCommandIo", "runTablesCommand"]);
  });

  it("both have the SPEC's types (type checker)", () => {
    expectTypeOf(tablesCommand.runTablesCommand).toEqualTypeOf<
      (io: TablesCommandIo) => Promise<0 | 1 | 2>
    >();
    expectTypeOf<TablesCommandIo>().toEqualTypeOf<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly repoDir: string;
      readonly factsPath: string;
      readonly fetch: FetchLike;
      readonly out: (line: string) => void;
      readonly err: (line: string) => void;
    }>();
  });
});

describe("WT1 imports", () => {
  /** What the module may import, besides its own files. */
  const ALLOWED = ["core", "config", "facts", "store"].map((name) => `../${name}/index.js`);

  it("output.ts and limits.ts, which the SPEC names, are files of the module", () => {
    expect(files).toContain("src/tables-command/output.ts");
    expect(files).toContain("src/tables-command/limits.ts");
  });

  it("every import is a file of the module or one of the four index files: no package and no node: built-in", () => {
    expect(files).toContain("src/tables-command/index.ts");
    for (const { file, text } of sources) {
      const refused = importSpecifiers(text).filter(
        (spec) => !/^\.\/[^/]+\.js$/.test(spec) && !ALLOWED.includes(spec),
      );
      expect(refused, file).toEqual([]);
      expect(hasComputedImport(text), file).toBe(false);
    }
  });

  it.each([
    ["facts", ["loadFacts", "pinnedTables"]],
    ["store", ["fetchWithholdingTables"]],
  ])("of src/%s only %j and types are used", (name, allowed) => {
    const values = sources.flatMap(({ text }) => valuesFrom(text, `../${name}/index.js`));
    expect([...new Set(values)].sort()).toEqual(allowed);
  });

  it("no file uses the global process, a timer, the clock or the console, or calls a fetch itself", () => {
    expect(files).toContain("src/tables-command/index.ts");
    for (const { file, text } of sources)
      expect(stripComments(text), file).not.toMatch(
        /\bprocess\b|\bfetch\s*\(|\bset(?:Timeout|Interval|Immediate)\b|\bAbortSignal\b|\bDate\b|\bperformance\b|\bTemporal\b|\bconsole\b|\bglobalThis\b|\bgetBuiltinModule\b|\bimport\.meta\b/,
      );
  });
});
