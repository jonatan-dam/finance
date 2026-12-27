// T093 check command: exports and imports (src/check-command/SPEC.md § Public API, § Imports and disk; criterion CK1).
// Checked over the module's source files, tests excluded. The package.json half of CK1 (no new dependency) is not a
// test here: no change in src/ could make such a test fail. B15 pins the dependencies
// (src/actual-sync/create-client.dependency.test.ts).
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
import * as checkCommand from "./index.js";
import type { CheckCommandIo } from "./index.js";

const INDEX = "src/check-command/index.ts";
const START = "src/check-command/start.ts";
const sources = moduleSources("check-command");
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

/**
 * The names that a source file imports or re-exports from `from` as values, not as types; "*" for any form without a
 * list of names.
 */
function valuesFrom(text: string, from: string): string[] {
  return parse(text).statements.flatMap((s): string[] => {
    if (!ts.isImportDeclaration(s) && !ts.isExportDeclaration(s)) return [];
    const specifier = s.moduleSpecifier;
    if (specifier === undefined || !ts.isStringLiteral(specifier) || specifier.text !== from)
      return [];
    const typeOnly = ts.isImportDeclaration(s)
      ? s.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
      : s.isTypeOnly;
    if (typeOnly) return [];
    const list = ts.isImportDeclaration(s) ? s.importClause?.namedBindings : s.exportClause;
    if (list === undefined || !(ts.isNamedImports(list) || ts.isNamedExports(list))) return ["*"];
    return list.elements.flatMap((e) => (e.isTypeOnly ? [] : [(e.propertyName ?? e.name).text]));
  });
}

describe("CK1 exports", () => {
  it("index.ts exports exactly runCheckCommand at run time", () => {
    expect(Object.keys(checkCommand)).toEqual(["runCheckCommand"]);
    expect(typeof checkCommand.runCheckCommand).toBe("function");
  });

  it("with the types counted, index.ts exports exactly runCheckCommand and CheckCommandIo", () => {
    const text = sources.find(({ file }) => file === INDEX)?.text ?? "";
    expect(exportedNames(text).sort()).toEqual(["CheckCommandIo", "runCheckCommand"]);
  });

  it("both have the SPEC's types (type checker)", () => {
    expectTypeOf(checkCommand.runCheckCommand).toEqualTypeOf<
      (io: CheckCommandIo) => Promise<0 | 1 | 2>
    >();
    expectTypeOf<CheckCommandIo>().toEqualTypeOf<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly repoDir: string;
      readonly stdoutIsTerminal: boolean;
      readonly out: (line: string) => void;
      readonly err: (line: string) => void;
    }>();
  });
});

/** What the module may import, besides its own files. */
const ALLOWED = [
  "../core/index.js",
  "../config/index.js",
  "../secret-refs/index.js",
  "../store/index.js",
  "../reconcile/index.js",
];

describe("CK1 imports", () => {
  it("every import is the module's own file or one of the five index files: no package and no node: built-in", () => {
    expect(sources.map(({ file }) => file)).toContain(INDEX);
    for (const { file, text } of sources) {
      const refused = importSpecifiers(text).filter(
        (spec) => !/^\.\/[^/]+\.js$/.test(spec) && !ALLOWED.includes(spec),
      );
      expect(refused, file).toEqual([]);
    }
  });

  it("no source file has a computed import, or reaches the process, the network or the console without one", () => {
    expect(sources.map(({ file }) => file)).toContain(INDEX);
    for (const { file, text } of sources) {
      expect(hasComputedImport(text), file).toBe(false);
      expect(stripComments(text), file).not.toMatch(
        /\bprocess\s*[.[]|\bconsole\s*[.[]|\bfetch\s*\(|\bglobalThis\b|\bgetBuiltinModule\b/,
      );
    }
  });

  it("start.ts, and no other file, imports src/secret-refs", () => {
    const importers = sources
      .filter(({ text }) => importSpecifiers(text).some((spec) => spec.includes("secret-refs")))
      .map(({ file }) => file);
    expect(importers).toEqual([START]);
  });

  it("of src/reconcile, only checkBalances and types are used", () => {
    const values = sources.flatMap(({ text }) => valuesFrom(text, "../reconcile/index.js"));
    expect([...new Set(values)]).toEqual(["checkBalances"]);
  });
});
