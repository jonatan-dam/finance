// T119 backup command: exports and imports (src/backup-command/SPEC.md § Public API, § Imports and disk; criterion BC1).
// Checked over the module's source files, tests excluded. The package.json half of BC1 is not a test here: no change in
// src/ could make such a test fail. The dependencies are pinned by B15 (src/actual-sync/create-client.dependency.test.ts),
// and who imports src/secret-refs also by SR1 (src/secret-refs/secret-refs.boundaries.test.ts).
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
import * as backupCommand from "./index.js";
import type { BackupCommandIo } from "./index.js";

const INDEX = "src/backup-command/index.ts";
const START = "src/backup-command/start.ts";
const sources = moduleSources("backup-command");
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

describe("BC1 exports", () => {
  it("index.ts exports exactly runBackupCommand at run time", () => {
    expect(Object.keys(backupCommand)).toEqual(["runBackupCommand"]);
    expect(typeof backupCommand.runBackupCommand).toBe("function");
  });

  it("with the types counted, index.ts exports exactly runBackupCommand and BackupCommandIo", () => {
    const text = sources.find(({ file }) => file === INDEX)?.text ?? "";
    expect(exportedNames(text).sort()).toEqual(["BackupCommandIo", "runBackupCommand"]);
  });

  it("both have the SPEC's types (type checker)", () => {
    expectTypeOf(backupCommand.runBackupCommand).toEqualTypeOf<
      (io: BackupCommandIo) => Promise<0 | 1 | 2>
    >();
    expectTypeOf<BackupCommandIo>().toEqualTypeOf<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly repoDir: string;
      readonly now: () => Date;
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
];

describe("BC1 imports", () => {
  it("every import is the module's own file or one of the four index files: no package and no node: built-in", () => {
    expect(sources.map(({ file }) => file)).toContain(INDEX);
    for (const { file, text } of sources) {
      const refused = importSpecifiers(text).filter(
        (spec) => !/^\.\/[^/]+\.js$/.test(spec) && !ALLOWED.includes(spec),
      );
      expect(refused, file).toEqual([]);
      expect(hasComputedImport(text), file).toBe(false);
    }
  });

  it("no source file uses the global process, a timer, fetch, the console or the clock of the machine", () => {
    expect(sources.map(({ file }) => file)).toContain(INDEX);
    for (const { file, text } of sources) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(
        /\bprocess\b|\bconsole\b|\bfetch\s*\(|\bglobalThis\b|\bgetBuiltinModule\b|\bimport\.meta\b/,
      );
      expect(code, file).not.toMatch(
        /\bDate\.now\b|\bnew Date\(\s*\)|\bperformance\b|\bTemporal\b|\bset(?:Timeout|Interval|Immediate)\b/,
      );
    }
  });

  it("of src/store, writeStoreBackup is the only value that is used, and openStore is named nowhere", () => {
    const values = sources.flatMap(({ text }) => valuesFrom(text, "../store/index.js"));
    expect([...new Set(values)]).toEqual(["writeStoreBackup"]);
    for (const { file, text } of sources)
      expect(stripComments(text), file).not.toMatch(/\bopenStore\b/);
  });

  it("start.ts, and no other file, imports src/secret-refs", () => {
    const importers = sources
      .filter(({ text }) => importSpecifiers(text).some((spec) => spec.includes("secret-refs")))
      .map(({ file }) => file);
    expect(importers).toEqual([START]);
  });
});
