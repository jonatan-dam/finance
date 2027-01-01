// T073 and T074 consent command: exports and imports (src/consent-command/SPEC.md § Public API, § Imports and
// disk; acceptance criterion CC1), and T078: the entry file main.ts, the module's one exception (§ Entry file; CC31).
// T155: the names of the SB1 route (CC1 as amended, and SL12); their types are in sb1.types.test.ts.
// T178: one more function, `sb1ReaderOptions`.
// T149: the questions in a terminal are in src/terminal, not here (src/terminal/SPEC.md, TQ9).
// Checked over the module's source files, tests excluded. The package.json half of CC1 and CC31
// (the script `finance:consent`, no new dependency) is not a test here: no change in src/ could make such a test
// fail. The dependencies are pinned by B15 (src/actual-sync/create-client.dependency.test.ts).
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
import type { AccountLink, EbOptions, HttpClient } from "../adapters/enable-banking/index.js";
import type { EnableBankingConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { ConsentRepository } from "../store/index.js";
import * as consentCommand from "./index.js";
import type { BankConsent, ConsentCommandIo } from "./index.js";

const INDEX = "src/consent-command/index.ts";
const MAIN = "src/consent-command/main.ts";
const allSources = moduleSources("consent-command");
/** Every file but the entry file, which has criteria of its own (CC31). */
const sources = allSources.filter(({ file }) => file !== MAIN);

/** Every name that a source file exports, types too. `export *` and a default export count as "*". */
function exportedNames(text: string): string[] {
  const source = ts.createSourceFile(INDEX, text, ts.ScriptTarget.Latest, true);
  return source.statements.flatMap((s): string[] => {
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

describe("CC1 exports", () => {
  it("index.ts exports exactly the seven functions of the SPEC at run time", () => {
    expect(Object.keys(consentCommand).sort()).toEqual([
      "aggregatorOptions",
      "readBankConsent",
      "readSb1Consent",
      "refreshSb1Access",
      "runConsentCommand",
      "sb1LoginOptions",
      "sb1ReaderOptions",
    ]);
    for (const value of Object.values(consentCommand)) expect(typeof value).toBe("function");
  });

  it("with the types counted, index.ts exports exactly those seven and the six types of the SPEC", () => {
    const text = sources.find(({ file }) => file === INDEX)?.text ?? "";
    expect(exportedNames(text).sort()).toEqual([
      "BankConsent",
      "ConsentCommandIo",
      "Sb1Access",
      "Sb1AccessDeps",
      "Sb1AccessError",
      "Sb1Consent",
      "aggregatorOptions",
      "readBankConsent",
      "readSb1Consent",
      "refreshSb1Access",
      "runConsentCommand",
      "sb1LoginOptions",
      "sb1ReaderOptions",
    ]);
  });

  it("runConsentCommand and ConsentCommandIo have the SPEC's types (type checker)", () => {
    expectTypeOf(consentCommand.runConsentCommand).toEqualTypeOf<
      (io: ConsentCommandIo) => Promise<0 | 1 | 2>
    >();
    expectTypeOf<ConsentCommandIo>().toEqualTypeOf<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly repoDir: string;
      readonly factsPath: string;
      readonly out: (line: string) => void;
      readonly err: (line: string) => void;
      readonly interactive: boolean;
      readonly ask: (
        prompt: string,
        options: { readonly hidden: boolean },
      ) => Promise<string | null>;
      readonly stopped: () => boolean;
      readonly now: () => Date;
      readonly sleep: (ms: number) => Promise<void>;
      readonly randomBytes: (count: number) => Uint8Array;
      readonly http: HttpClient;
    }>();
  });

  it("readBankConsent, aggregatorOptions and BankConsent have the SPEC's types (type checker)", () => {
    expectTypeOf<BankConsent>().toEqualTypeOf<{
      readonly consent: { readonly id: string; readonly validUntil: Date } | null;
      readonly links: readonly AccountLink[];
    }>();
    expectTypeOf(consentCommand.readBankConsent).toEqualTypeOf<
      (
        consents: ConsentRepository,
        bankId: string,
        accountIds: readonly string[],
      ) => Promise<MoneyResult<BankConsent, { readonly kind: "storage" | "stored-invalid" }>>
    >();
    expectTypeOf(consentCommand.aggregatorOptions).toEqualTypeOf<
      (
        facts: FactIndex,
        config: EnableBankingConfig,
      ) => MoneyResult<
        EbOptions,
        { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string }
      >
    >();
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
];

describe("CC1 imports: only the seven index files, no package and no node: built-in", () => {
  it("every import in every source file is the module's own file or one of the seven index files", () => {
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
      // Only main.ts uses the program's location and the real clock (§ Imports and disk, T078).
      expect(stripComments(text), file).not.toMatch(
        /\bimport\.meta\b|\bDate\.now\b|\bnew Date\(\s*\)/,
      );
    }
  });
});

/** The text of a file that T078 adds; fails while there is no such file. */
function textOf(file: string): string {
  const found = allSources.find((source) => source.file === file);
  if (found === undefined) throw new Error(`not implemented: ${file} does not exist`);
  return found.text;
}

/** The files of src, tests and scripts that import this file. */
function importersOf(target: string): string[] {
  const files = ["src", "tests", "scripts"].flatMap((dir) =>
    readdirSync(repoPath(dir), { recursive: true, encoding: "utf8" })
      .filter((name) => /\.[cm]?[jt]s$/.test(name))
      .map((name) => `${dir}/${name}`),
  );
  expect(files).toContain(target);
  return files.filter((file) =>
    importSpecifiers(readFileSync(repoPath(file), "utf8")).some(
      (spec) =>
        spec.startsWith(".") &&
        join(dirname(file), spec).replace(/(\.[jt]s)?$/, "") === target.replace(/\.ts$/, ""),
    ),
  );
}

describe("CC31 the entry file main.ts", () => {
  it("exists and exports nothing", () => {
    expect(exportedNames(textOf(MAIN))).toEqual([]);
  });

  it("imports only the module's index file, ../terminal/index.js, the adapter's index file, node:module, node:path and node:crypto", () => {
    const text = textOf(MAIN);
    const allowed =
      /^(?:\.\/index\.(?:js|ts)|\.\.\/terminal\/index\.js|\.\.\/adapters\/enable-banking\/index\.(?:js|ts)|node:(?:module|path|crypto))$/;
    expect(importSpecifiers(text).filter((spec) => !allowed.test(spec))).toEqual([]);
    expect(importSpecifiers(text)).toContain("../terminal/index.js");
    expect(hasComputedImport(text)).toBe(false);
    // Nor a built-in without an import.
    expect(stripComments(text)).not.toMatch(/\bgetBuiltinModule\b/);
  });

  it("is imported by no file of src, tests or scripts", () => {
    textOf(MAIN);
    expect(importersOf(MAIN)).toEqual([]);
  });
});

describe("TQ9 the questions in a terminal are not in this module any more", () => {
  it("no source file but main.ts contains createAsk, TerminalParts, QUIET_INPUT_MS or MAX_HIDDEN_LINE_LENGTH", () => {
    expect(sources.map(({ file }) => file)).toContain(INDEX);
    for (const { file, text } of sources)
      expect(text, file).not.toMatch(
        /createAsk|TerminalParts|QUIET_INPUT_MS|MAX_HIDDEN_LINE_LENGTH/,
      );
  });

  it("CC31 main.ts is the only file of the module with a timer", () => {
    const withTimer = allSources.filter(({ text }) =>
      /\bset(?:Timeout|Interval|Immediate)\b/.test(stripComments(text)),
    );
    expect(withTimer.map((source) => source.file)).toEqual([MAIN]);
  });
});
