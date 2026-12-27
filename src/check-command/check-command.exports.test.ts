// T093 check command: exports and imports (src/check-command/SPEC.md § Public API, § Imports and disk; criterion CK1),
// T094: the entry file main.ts, the module's one exception (§ Entry file; CE1), and T102: dataDir, src/facts and src/tax
// (CG1), and T107: src/ingest (CP1). Checked over the module's source
// files, tests excluded. The package.json half of CK1 and CE1 (the script `finance:check`, no new dependency) is not a
// test here: no change in src/ could make such a test fail. B15 pins the dependencies
// (src/actual-sync/create-client.dependency.test.ts).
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
import * as checkCommand from "./index.js";
import type { CheckCommandIo } from "./index.js";

const INDEX = "src/check-command/index.ts";
const START = "src/check-command/start.ts";
const MAIN = "src/check-command/main.ts";
const allSources = moduleSources("check-command");
/** Every file but the entry file, which has a criterion of its own (CE1). */
const sources = allSources.filter(({ file }) => file !== MAIN);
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
    // `Required`, because the interface stub of T102 leaves dataDir optional; the test after this one refuses that.
    expectTypeOf<Required<CheckCommandIo>>().toEqualTypeOf<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly repoDir: string;
      readonly dataDir: string;
      readonly stdoutIsTerminal: boolean;
      readonly out: (line: string) => void;
      readonly err: (line: string) => void;
    }>();
  });

  it("CG1 every field of CheckCommandIo is required, dataDir included", () => {
    const io = sources
      .flatMap(({ text }) => [...parse(text).statements])
      .filter((s) => ts.isTypeAliasDeclaration(s))
      .filter(({ name }) => name.text === "CheckCommandIo");
    const fields = io.flatMap(({ type }) =>
      ts.isTypeLiteralNode(type) ? type.members.filter((m) => ts.isPropertySignature(m)) : [],
    );
    expect(fields.map(({ name }) => name.getText()).sort()).toEqual([
      ...["args", "dataDir", "env", "err", "out", "repoDir", "stdoutIsTerminal"],
    ]);
    const optional = fields.filter(({ questionToken }) => questionToken !== undefined);
    expect(optional.map(({ name }) => name.getText())).toEqual([]);
  });
});

/** What the module may import, besides its own files. */
const ALLOWED = [
  "../core/index.js",
  "../config/index.js",
  "../secret-refs/index.js",
  "../store/index.js",
  "../ingest/index.js",
  "../reconcile/index.js",
  "../facts/index.js",
  "../tax/index.js",
];

describe("CK1 imports", () => {
  it("every import is the module's own file or one of the eight index files: no package and no node: built-in", () => {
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

  it("CP1 of src/ingest, only storedImportProgress and types are used", () => {
    const values = sources.flatMap(({ text }) => valuesFrom(text, "../ingest/index.js"));
    expect([...new Set(values)]).toEqual(["storedImportProgress"]);
  });

  it("CT1 of src/reconcile, only checkBalances, findTransfers and types are used", () => {
    const values = sources.flatMap(({ text }) => valuesFrom(text, "../reconcile/index.js"));
    expect([...new Set(values)].sort()).toEqual(["checkBalances", "findTransfers"]);
  });

  it("CG1 of src/facts, only loadData and types are used, and of src/tax only taxCardGap and types", () => {
    const valuesOf = (from: string): string[] => [
      ...new Set(sources.flatMap(({ text }) => valuesFrom(text, from))),
    ];
    expect(valuesOf("../facts/index.js")).toEqual(["loadData"]);
    expect(valuesOf("../tax/index.js")).toEqual(["taxCardGap"]);
  });
});

describe("CE1 the entry file main.ts", () => {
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

  it("uses no clock, no timer and no fetch", () => {
    expect(stripComments(mainText())).not.toMatch(
      /\bDate\b|\bperformance\b|\bhrtime\b|\bset(?:Timeout|Interval|Immediate)\b|\bfetch\b/,
    );
  });

  it("is the only file of the module that uses the global process and import.meta", () => {
    const using = (pattern: RegExp): string[] =>
      allSources.filter(({ text }) => pattern.test(stripComments(text))).map(({ file }) => file);
    expect(using(/\bprocess\b/)).toEqual([MAIN]);
    expect(using(/\bimport\.meta\b/)).toEqual([MAIN]);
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
