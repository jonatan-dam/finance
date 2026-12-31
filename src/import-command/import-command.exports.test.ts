// T080 import command: exports and imports (src/import-command/SPEC.md § Public API, § Imports and disk; criterion
// IC1), and T081: the entry file main.ts, the module's one exception (§ Entry file; IE1). Checked over the module's
// source files, tests excluded. The package.json half of IC1 and IE1 (the script `finance:import`, no new dependency)
// is not a test here: no change in src/ could make such a test fail. The dependencies are pinned by B15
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
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { HttpClient } from "../adapters/enable-banking/index.js";
import * as importCommand from "./index.js";
import type { ImportCommandIo } from "./index.js";

const INDEX = "src/import-command/index.ts";
const START = "src/import-command/start.ts";
const MAIN = "src/import-command/main.ts";
const allSources = moduleSources("import-command");
/** Every file but the entry file, which has criteria of its own (IE1). */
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
    // `Required`, because the interface stub of T186 leaves randomBytes optional; the test after this one refuses that.
    expectTypeOf<Required<ImportCommandIo>>().toEqualTypeOf<{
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
      readonly randomBytes: (count: number) => Uint8Array;
    }>();
  });

  it("IB1 ImportCommandIo has exactly the fields of the SPEC, each required, randomBytes included", () => {
    const fields = sources
      .flatMap(({ text }) => [...parse(text).statements])
      .filter((s) => ts.isTypeAliasDeclaration(s))
      .filter(({ name }) => name.text === "ImportCommandIo")
      .flatMap(({ type }) =>
        ts.isTypeLiteralNode(type) ? type.members.filter((m) => ts.isPropertySignature(m)) : [],
      );
    expect(fields.map(({ name }) => name.getText()).sort()).toEqual([
      ...["args", "env", "err", "factsPath", "http", "now", "out", "randomBytes", "repoDir"],
      ...["sleep", "stopped"],
    ]);
    const optional = fields.filter(({ questionToken }) => questionToken !== undefined);
    expect(optional.map(({ name }) => name.getText())).toEqual([]);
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
  "../adapters/sb1/index.js",
  "../ingest/index.js",
  "../consent-command/index.js",
];

describe("IC1 imports", () => {
  it("every import is the module's own file or one of the nine index files: no package and no node: built-in", () => {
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
      // Only main.ts uses the program's location, the real clock and a timer (§ Imports and disk, T081).
      expect(stripComments(text), file).not.toMatch(
        /\bimport\.meta\b|\bDate\.now\b|\bnew Date\(\s*\)|\bset(?:Timeout|Interval|Immediate)\b/,
      );
    }
  });

  it("start.ts, and no other file, imports src/secret-refs", () => {
    const importers = sources
      .filter(({ text }) => importSpecifiers(text).some((spec) => spec.includes("secret-refs")))
      .map(({ file }) => file);
    expect(importers).toEqual([START]);
  });

  it("IB1 of src/consent-command, exactly the six names of the SPEC are used", () => {
    const names = sources.flatMap(({ text }) => namesFrom(text, "../consent-command/index.js"));
    expect([...new Set(names)].sort()).toEqual([
      ...["aggregatorOptions", "readBankConsent", "readSb1Consent", "refreshSb1Access"],
      ...["sb1LoginOptions", "sb1ReaderOptions"],
    ]);
  });
});

describe("IE1 the entry file main.ts", () => {
  /** The text of main.ts; fails while there is no such file. */
  function mainText(): string {
    const found = allSources.find(({ file }) => file === MAIN);
    if (found === undefined) throw new Error(`not implemented: ${MAIN} does not exist`);
    return found.text;
  }

  it("exists and exports nothing", () => {
    expect(exportedNames(mainText())).toEqual([]);
  });

  it("imports only the module's index file, the adapter's index file, node:module, node:path and node:crypto", () => {
    const text = mainText();
    const allowed =
      /^(?:\.\/index\.(?:js|ts)|\.\.\/adapters\/enable-banking\/index\.(?:js|ts)|node:module|node:path|node:crypto)$/;
    expect(importSpecifiers(text).filter((spec) => !allowed.test(spec))).toEqual([]);
    expect(hasComputedImport(text)).toBe(false);
    // Nor a built-in without an import.
    expect(stripComments(text)).not.toMatch(/\bgetBuiltinModule\b/);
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
