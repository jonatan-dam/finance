// T192 alert command: exports and imports (src/alert-command/SPEC.md § Alert command, § Imports and disk; criterion AC1).
// Checked over the module's source files, tests and the later entry file main.ts (T193) excluded. That package.json has
// no new dependency is not a test here: no change in src/ could make such a test fail. B15 pins the dependencies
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
import type { MailIo } from "../alerts/index.js";
import * as alertCommand from "./index.js";
import type { AlertCommandIo } from "./index.js";

const INDEX = "src/alert-command/index.ts";
const START = "src/alert-command/start.ts";
const RUN = "src/alert-command/run.ts";
const sources = moduleSources("alert-command").filter(
  ({ file }) => file !== "src/alert-command/main.ts",
);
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

/** The names that a file imports or re-exports from `from` as values; "*" for any form without a list of names. */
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

/** Every module that may be imported, with the values that may be used (§ Imports and disk). */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  "../core/index.js": [],
  "../config/index.js": ["configPathFromEnv", "formatConfigIssues", "loadConfig"],
  "../store/index.js": ["openStore"],
  "../secret-refs/index.js": ["formatSecretError", "openSecrets"],
  "../consent-command/index.js": ["readBankConsent"],
  "../ingest/index.js": ["storedImportProgress"],
  "../reconcile/index.js": ["checkBalances"],
  "../facts/index.js": ["loadData"],
  "../tax/index.js": ["taxCardGap"],
  "../alerts/index.js": [
    ...["balanceAlerts", "consentAlerts", "importAlerts"],
    ...["planAlerts", "sendAlertMail", "taxCardAlerts"],
  ],
};

describe("AC1 exports", () => {
  it("index.ts exports exactly runAlertCommand at run time", () => {
    expect(Object.keys(alertCommand)).toEqual(["runAlertCommand"]);
    expect(typeof alertCommand.runAlertCommand).toBe("function");
  });

  it("with the types counted, index.ts exports exactly runAlertCommand and AlertCommandIo", () => {
    const text = sources.find(({ file }) => file === INDEX)?.text ?? "";
    expect(exportedNames(text).sort()).toEqual(["AlertCommandIo", "runAlertCommand"]);
  });

  it("both have the SPEC's types (type checker)", () => {
    expectTypeOf(alertCommand.runAlertCommand).toEqualTypeOf<
      (io: AlertCommandIo) => Promise<0 | 1 | 2>
    >();
    expectTypeOf<AlertCommandIo>().toEqualTypeOf<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly repoDir: string;
      readonly dataDir: string;
      readonly out: (line: string) => void;
      readonly err: (line: string) => void;
      readonly now: () => Date;
      readonly connect: MailIo["connect"];
      readonly randomBytes: MailIo["randomBytes"];
    }>();
  });

  it("the internal run.ts exports runAlerts and its type AlertRun, and index.ts neither", () => {
    const text = sources.find(({ file }) => file === RUN)?.text ?? "";
    expect(exportedNames(text)).toEqual(expect.arrayContaining(["AlertRun", "runAlerts"]));
    expect(Object.keys(alertCommand)).not.toContain("runAlerts");
  });
});

describe("AC1 imports", () => {
  it("every import is the module's own file or one of the ten index files: no package and no node: built-in", () => {
    expect(sources.map(({ file }) => file)).toContain(INDEX);
    for (const { file, text } of sources) {
      expect(hasComputedImport(text), file).toBe(false);
      const refused = importSpecifiers(text).filter(
        (spec) => !/^\.\/[^/]+\.js$/.test(spec) && !Object.hasOwn(ALLOWED, spec),
      );
      expect(refused, file).toEqual([]);
    }
  });

  it.each(Object.entries(ALLOWED))(
    "of %s exactly the values of the SPEC are used, besides types",
    (from, values) => {
      // Of src/core no value may be used, and then no file has to import it.
      const used = sources.flatMap(({ text }) => valuesFrom(text, from));
      expect([...new Set(used)].sort()).toEqual([...values].sort());
      if (values.length === 0) expect(sources.map(({ file }) => file)).toContain(START);
    },
  );

  it("start.ts, and no other file, imports src/secret-refs", () => {
    const importers = sources
      .filter(({ text }) => importSpecifiers(text).some((spec) => spec.includes("secret-refs")))
      .map(({ file }) => file);
    expect(importers).toEqual([START]);
  });
});

describe("AC1 the process, the clock and the network", () => {
  it("no source file uses the process, a timer, fetch, the console, a random source or the clock", () => {
    expect(sources.map(({ file }) => file)).toContain(INDEX);
    for (const { file, text } of sources) {
      const code = stripComments(text);
      expect(code, file).not.toMatch(
        /\bprocess\b|\bglobalThis\b|\bglobal\b|\bgetBuiltinModule\b|\bimport\.meta\b|\bconsole\b/,
      );
      expect(code, file).not.toMatch(
        /\bset(?:Timeout|Interval|Immediate)\b|\bqueueMicrotask\b|\bfetch\b|\bWebSocket\b/,
      );
      expect(code, file).not.toMatch(/\bMath\s*\.\s*random\b|\bcrypto\b|\bperformance\b/);
      expect(code, file).not.toMatch(
        /\bnew\s+Date\s*(?:\(\s*\)|(?!\s*\())|\bDate\s*\.\s*now\b|(?<!new\s)\bDate\s*\(/,
      );
    }
  });
});
