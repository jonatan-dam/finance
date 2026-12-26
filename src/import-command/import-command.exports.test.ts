// T080 import command: exports and imports (src/import-command/SPEC.md § Public API, § Imports and disk; criterion
// IC1). Checked over the module's source files, tests excluded. The package.json half of IC1 (no new dependency) is
// not a test here: no change in src/ could make such a test fail. The dependencies are pinned by B15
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
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { HttpClient } from "../adapters/enable-banking/index.js";
import * as importCommand from "./index.js";
import type { ImportCommandIo } from "./index.js";

const INDEX = "src/import-command/index.ts";
const START = "src/import-command/start.ts";
const sources = moduleSources("import-command");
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

/** The names that a source file imports or re-exports from `from`; "*" for any form without a list of names. */
function namesFrom(text: string, from: string): string[] {
  return parse(text).statements.flatMap((s): string[] => {
    if (!ts.isImportDeclaration(s) && !ts.isExportDeclaration(s)) return [];
    const specifier = s.moduleSpecifier;
    if (specifier === undefined || !ts.isStringLiteral(specifier) || specifier.text !== from)
      return [];
    const list = ts.isImportDeclaration(s) ? s.importClause?.namedBindings : s.exportClause;
    if (list === undefined || !(ts.isNamedImports(list) || ts.isNamedExports(list))) return ["*"];
    return list.elements.map((e) => (e.propertyName ?? e.name).text);
  });
}

describe("IC1 exports", () => {
  it("index.ts exports exactly runImportCommand at run time", () => {
    expect(Object.keys(importCommand)).toEqual(["runImportCommand"]);
    expect(typeof importCommand.runImportCommand).toBe("function");
  });

  it("with the types counted, index.ts exports exactly runImportCommand and ImportCommandIo", () => {
    const text = sources.find(({ file }) => file === INDEX)?.text ?? "";
    expect(exportedNames(text).sort()).toEqual(["ImportCommandIo", "runImportCommand"]);
  });

  it("both have the SPEC's types (type checker)", () => {
    expectTypeOf(importCommand.runImportCommand).toEqualTypeOf<
      (io: ImportCommandIo) => Promise<0 | 1 | 2>
    >();
    expectTypeOf<ImportCommandIo>().toEqualTypeOf<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly repoDir: string;
      readonly factsPath: string;
      readonly out: (line: string) => void;
      readonly err: (line: string) => void;
      readonly stopped: () => boolean;
      readonly now: () => Date;
      readonly sleep: (ms: number) => Promise<void>;
      readonly http: HttpClient;
    }>();
  });
});

/** What the module may import, besides its own files. */
const ALLOWED = [
  "../core/index.js",
  "../config/index.js",
  "../facts/index.js",
  "../secret-refs/index.js",
  "../store/index.js",
  "../adapters/enable-banking/index.js",
  "../ingest/index.js",
  "../consent-command/index.js",
];

describe("IC1 imports", () => {
  it("every import is the module's own file or one of the eight index files: no package and no node: built-in", () => {
    expect(sources.map(({ file }) => file)).toContain(INDEX);
    for (const { file, text } of sources) {
      const refused = importSpecifiers(text).filter(
        (spec) => !/^\.\/[^/]+\.js$/.test(spec) && !ALLOWED.includes(spec),
      );
      expect(refused, file).toEqual([]);
    }
  });

  it("no source file has a computed import, or reaches a built-in, the network or the console without one", () => {
    expect(sources.map(({ file }) => file)).toContain(INDEX);
    for (const { file, text } of sources) {
      expect(hasComputedImport(text), file).toBe(false);
      expect(stripComments(text), file).not.toMatch(
        /\bprocess\s*\.|\bconsole\s*\.|\bfetch\s*\(|\bglobalThis\b|\bgetBuiltinModule\b/,
      );
    }
  });

  it("start.ts, and no other file, imports src/secret-refs", () => {
    const importers = sources
      .filter(({ text }) => importSpecifiers(text).some((spec) => spec.includes("secret-refs")))
      .map(({ file }) => file);
    expect(importers).toEqual([START]);
  });

  it("of src/consent-command, exactly readBankConsent and aggregatorOptions are used", () => {
    const names = sources.flatMap(({ text }) => namesFrom(text, "../consent-command/index.js"));
    expect([...new Set(names)].sort()).toEqual(["aggregatorOptions", "readBankConsent"]);
  });
});
