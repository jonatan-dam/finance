// T119 backup command: exports and imports (src/backup-command/SPEC.md § Public API, § Imports and disk; criterion BC1),
// and the module's two exceptions, the entry files main.ts (T120; § Entry file; BE1) and restore-main.ts (T122; § Entry
// file of the restore; RP1). Checked over the module's source files, tests excluded. The package.json half of BC1, BE1
// and RP1 (the scripts `finance:backup` and `finance:restore`, no new dependency) is not a test here: no change in src/
// could make such a test fail. The dependencies are pinned by B15 (src/actual-sync/create-client.dependency.test.ts), and
// who imports src/secret-refs also by SR1 (src/secret-refs/secret-refs.boundaries.test.ts).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
import * as backupCommand from "./index.js";
import type { BackupCommandIo } from "./index.js";

const INDEX = "src/backup-command/index.ts";
const START = "src/backup-command/start.ts";
const MAIN = "src/backup-command/main.ts";
const RESTORE_MAIN = "src/backup-command/restore-main.ts";
const allSources = moduleSources("backup-command");
/** Every file but the two entry files, which have criteria of their own (BE1 and RP1). */
const sources = allSources.filter(({ file }) => file !== MAIN && file !== RESTORE_MAIN);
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
  it("index.ts exports exactly runBackupCommand and runRestoreCommand at run time", () => {
    expect(Object.keys(backupCommand).sort()).toEqual(["runBackupCommand", "runRestoreCommand"]);
    expect(typeof backupCommand.runBackupCommand).toBe("function");
  });

  it("with the types counted, index.ts exports exactly the two functions, BackupCommandIo and RestoreCommandIo", () => {
    const text = sources.find(({ file }) => file === INDEX)?.text ?? "";
    expect(exportedNames(text).sort()).toEqual([
      "BackupCommandIo",
      "RestoreCommandIo",
      "runBackupCommand",
      "runRestoreCommand",
    ]);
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

  it("of src/store, writeStoreBackup and restoreStoreBackup are the only values that are used, and openStore is named nowhere", () => {
    const values = sources.flatMap(({ text }) => valuesFrom(text, "../store/index.js"));
    expect([...new Set(values)].sort()).toEqual(["restoreStoreBackup", "writeStoreBackup"]);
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

describe("BE1 the entry file main.ts", () => {
  /** The text of main.ts; fails while there is no such file. */
  function mainText(): string {
    const found = allSources.find(({ file }) => file === MAIN);
    if (found === undefined) throw new Error(`not implemented: ${MAIN} does not exist`);
    return found.text;
  }

  it("exists and exports nothing", () => {
    expect(exportedNames(mainText())).toEqual([]);
  });

  it("imports only the module's index file, node:module and node:path", () => {
    const text = mainText();
    const allowed = /^(?:\.\/index\.(?:js|ts)|node:module|node:path)$/;
    expect(importSpecifiers(text).filter((spec) => !allowed.test(spec))).toEqual([]);
    expect(hasComputedImport(text)).toBe(false);
    // Nor a built-in without an import.
    expect(stripComments(text)).not.toMatch(/\bgetBuiltinModule\b/);
  });

  it("uses no timer and no fetch", () => {
    expect(stripComments(mainText())).not.toMatch(
      /\bset(?:Timeout|Interval|Immediate)\b|\bfetch\b/,
    );
  });

  it("and restore-main.ts are the only files of the module that use the global process and import.meta, and only main.ts uses the clock", () => {
    const using = (pattern: RegExp): string[] =>
      allSources
        .filter(({ text }) => pattern.test(stripComments(text)))
        .map(({ file }) => file)
        .sort();
    expect(using(/\bprocess\b/)).toEqual([MAIN, RESTORE_MAIN]);
    expect(using(/\bimport\.meta\b/)).toEqual([MAIN, RESTORE_MAIN]);
    expect(using(/\bDate\.now\b|\bnew Date\(\s*\)|\bTemporal\.Now\b/)).toEqual([MAIN]);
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
        (spec) =>
          spec.startsWith(".") &&
          join(dirname(file), spec).replace(/(\.[jt]s)?$/, "") === MAIN.replace(/\.ts$/, ""),
      ),
    );
    expect(importers).toEqual([]);
  });
});

describe("RP1 the entry file restore-main.ts", () => {
  /** The text of restore-main.ts; fails while there is no such file. */
  function restoreMainText(): string {
    const found = allSources.find(({ file }) => file === RESTORE_MAIN);
    if (found === undefined) throw new Error(`not implemented: ${RESTORE_MAIN} does not exist`);
    return found.text;
  }

  it("exists and exports nothing", () => {
    expect(exportedNames(restoreMainText())).toEqual([]);
  });

  it("imports only the module's index file, node:module and node:path, and so not main.ts", () => {
    const text = restoreMainText();
    const allowed = /^(?:\.\/index\.(?:js|ts)|node:module|node:path)$/;
    expect(importSpecifiers(text).filter((spec) => !allowed.test(spec))).toEqual([]);
    expect(hasComputedImport(text)).toBe(false);
    // Nor a built-in without an import.
    expect(stripComments(text)).not.toMatch(/\bgetBuiltinModule\b/);
  });

  it("uses no clock, no timer and no fetch", () => {
    const code = stripComments(restoreMainText());
    expect(code).not.toMatch(/\bDate\b|\bperformance\b|\bTemporal\b|\bhrtime\b|\buptime\b/);
    expect(code).not.toMatch(/\bset(?:Timeout|Interval|Immediate)\b|\bfetch\b/);
  });

  it("is imported by no file of src, tests or scripts", () => {
    restoreMainText();
    const files = ["src", "tests", "scripts"].flatMap((dir) =>
      readdirSync(repoPath(dir), { recursive: true, encoding: "utf8" })
        .filter((name) => /\.[cm]?[jt]s$/.test(name))
        .map((name) => `${dir}/${name}`),
    );
    expect(files).toContain(RESTORE_MAIN);
    const target = RESTORE_MAIN.replace(/\.ts$/, "");
    const importers = files.filter((file) =>
      importSpecifiers(readFileSync(repoPath(file), "utf8")).some(
        (spec) =>
          spec.startsWith(".") && join(dirname(file), spec).replace(/(\.[jt]s)?$/, "") === target,
      ),
    );
    expect(importers).toEqual([]);
  });
});
