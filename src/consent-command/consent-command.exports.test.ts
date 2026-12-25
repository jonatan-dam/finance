// T073 and T074 consent command: exports and imports (src/consent-command/SPEC.md § Public API, § Imports and
// disk; acceptance criterion CC1). Checked over the module's source files, tests excluded. The
// package.json half of CC1 (no new dependency) is not a test here: no change in src/ could make such a test
// fail. The dependencies are pinned by B15 (src/actual-sync/create-client.dependency.test.ts).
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
import type { AccountLink, EbOptions, HttpClient } from "../adapters/enable-banking/index.js";
import type { EnableBankingConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { ConsentRepository } from "../store/index.js";
import * as consentCommand from "./index.js";
import type { BankConsent, ConsentCommandIo } from "./index.js";

const INDEX = "src/consent-command/index.ts";
const sources = moduleSources("consent-command");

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
  it("index.ts exports exactly runConsentCommand, readBankConsent and aggregatorOptions at run time", () => {
    expect(Object.keys(consentCommand).sort()).toEqual([
      "aggregatorOptions",
      "readBankConsent",
      "runConsentCommand",
    ]);
    for (const value of Object.values(consentCommand)) expect(typeof value).toBe("function");
  });

  it("with the types counted, index.ts exports exactly those three, BankConsent and ConsentCommandIo", () => {
    const text = sources.find(({ file }) => file === INDEX)?.text ?? "";
    expect(exportedNames(text).sort()).toEqual([
      "BankConsent",
      "ConsentCommandIo",
      "aggregatorOptions",
      "readBankConsent",
      "runConsentCommand",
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
];

describe("CC1 imports: only the six index files, no package and no node: built-in", () => {
  it("every import in every source file is the module's own file or one of the six index files", () => {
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
});
