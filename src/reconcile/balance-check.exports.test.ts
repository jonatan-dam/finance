// T089 reconcile: exports, signatures and imports of the balance check (src/reconcile/SPEC.md § Public API ›
// Balance check, § Privacy and imports; acceptance criterion BC1). Everything here is read from the source files
// or checked by the type checker.
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  hasComputedImport,
  importSpecifiers,
  moduleSources,
} from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
import type { AccountConfig, InstanceConfig } from "../config/index.js";
import type { IsoDate, Money } from "../core/index.js";
import type { ImportRepository } from "../store/index.js";
import type {
  AccountBalanceCheck,
  BalanceCheckInput,
  BalanceCheckRules,
  BalanceComparison,
  BalanceGap,
  BalanceUnknown,
  BookedAmount,
  SavedBalance,
} from "./index.js";
import { balanceCheckRules, checkBalances, compareBalances } from "./index.js";

const sourceOf = (file: string, text: string) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

/** Every name that `src/reconcile/index.ts` exports, types included; "*" for a star export. */
function exportedNames(): string[] {
  const file = "src/reconcile/index.ts";
  const names: string[] = [];
  for (const s of sourceOf(file, readFileSync(repoPath(file), "utf8")).statements) {
    if (ts.isExportAssignment(s)) names.push("default");
    if (ts.isExportDeclaration(s)) {
      if (s.exportClause === undefined || !ts.isNamedExports(s.exportClause)) names.push("*");
      else names.push(...s.exportClause.elements.map(({ name }) => name.text));
    }
    if (!ts.canHaveModifiers(s)) continue;
    if (!ts.getModifiers(s)?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isVariableStatement(s))
      names.push(...s.declarationList.declarations.map(({ name }) => name.getText()));
    else names.push((s as ts.DeclarationStatement).name?.getText() ?? "default");
  }
  return names.sort();
}

describe("BC1 src/reconcile/index.ts exports the balance check of § Public API", () => {
  it("exports exactly the types and functions of § Balance check, for TM1 of § Transfer matching and for BA1 of § Balance in Actual", () => {
    expect(exportedNames()).toEqual([
      "AccountBalanceCheck",
      "ActualCheckError",
      "ActualComparison",
      "ActualComparisonInput",
      "ActualUnknown",
      "BalanceCheckInput",
      "BalanceCheckRules",
      "BalanceComparison",
      "BalanceGap",
      "BalanceUnknown",
      "BookedAmount",
      "PushedAccount",
      "SavedBalance",
      "StoredBalances",
      "StoredBalancesResult",
      "TransferCheck",
      "TransferMatches",
      "TransferPair",
      "TransferRecord",
      "balanceCheckRules",
      "checkActualBalance",
      "checkBalances",
      "compareBalances",
      "compareWithActual",
      "findTransfers",
      "matchTransfers",
      "readStoredBalances",
    ]);
  });

  it("the three functions have the signatures of the SPEC (checked by the type checker)", () => {
    expectTypeOf(compareBalances).toEqualTypeOf<
      (input: BalanceCheckInput) => BalanceComparison | BalanceUnknown
    >();
    expectTypeOf(balanceCheckRules).toEqualTypeOf<
      (
        account: AccountConfig,
        config: InstanceConfig,
      ) =>
        | { readonly ok: true; readonly value: BalanceCheckRules }
        | { readonly ok: false; readonly error: "not-configured" | "balance-includes-pending" }
    >();
    expectTypeOf(checkBalances).toEqualTypeOf<
      (imports: ImportRepository, config: InstanceConfig) => Promise<readonly AccountBalanceCheck[]>
    >();
  });

  it("the input types have the fields of the SPEC (checked by the type checker)", () => {
    expectTypeOf<SavedBalance>().toEqualTypeOf<{
      readonly number: number;
      readonly day: IsoDate;
      readonly amount: Money;
      readonly balanceType: string;
      readonly referenceDate: IsoDate | null;
    }>();
    expectTypeOf<BookedAmount>().toEqualTypeOf<{
      readonly number: number;
      readonly bookingDate: IsoDate;
      readonly amount: Money;
    }>();
    expectTypeOf<BalanceCheckRules>().toEqualTypeOf<{
      readonly balanceType: string;
      readonly sign: "owed_negative" | "owed_positive";
      readonly from: IsoDate | null;
      readonly toleranceOre: Money;
    }>();
    expectTypeOf<BalanceCheckInput>().toEqualTypeOf<{
      readonly balances: readonly SavedBalance[];
      readonly records: readonly BookedAmount[];
      readonly importedTo: IsoDate | null;
      readonly rules: BalanceCheckRules;
    }>();
  });

  it("the result types have the fields of the SPEC (checked by the type checker)", () => {
    expectTypeOf<BalanceGap>().toEqualTypeOf<{
      readonly from: IsoDate;
      readonly to: IsoDate;
      readonly difference: Money;
      readonly confirmed: boolean;
    }>();
    expectTypeOf<BalanceComparison>().toEqualTypeOf<{
      readonly kind: "equal" | "mismatch" | "unconfirmed";
      readonly from: IsoDate;
      readonly to: IsoDate;
      readonly compared: number;
      readonly newerNotCompared: number;
      readonly difference: Money;
      readonly gaps: readonly BalanceGap[];
    }>();
    expectTypeOf<BalanceUnknown>().toEqualTypeOf<{
      readonly kind: "unknown";
      readonly reason: "not-configured" | "balance-includes-pending" | "too-few-balances";
    }>();
    expectTypeOf<AccountBalanceCheck>().toEqualTypeOf<{
      readonly accountId: string;
      readonly result:
        | BalanceComparison
        | BalanceUnknown
        | {
            readonly kind: "error";
            readonly code: "storage" | "stored-invalid" | "amount-out-of-range";
          };
    }>();
  });
});

describe("BC1 the source files of src/reconcile import only what § Privacy and imports allows", () => {
  const SOURCES = moduleSources("reconcile");
  const INGEST = "../ingest/index.js";
  const ALLOWED = ["../core/index.js", "../config/index.js", "../store/index.js", INGEST];

  it("only its own files and the index files of core, config, store and ingest: no package, no node: built-in", () => {
    const specifiers = SOURCES.flatMap(({ file, text }) =>
      importSpecifiers(text).map((specifier) => ({ file, specifier })),
    );
    expect(specifiers.length).toBeGreaterThan(0);
    expect(
      specifiers.filter(
        ({ specifier }) => !ALLOWED.includes(specifier) && !/^\.\/[a-z0-9-]+\.js$/.test(specifier),
      ),
    ).toEqual([]);
    expect(SOURCES.filter(({ text }) => hasComputedImport(text)).map(({ file }) => file)).toEqual(
      [],
    );
  });

  it("from src/ingest only storedRecords, storedImportedTo and types", () => {
    const others: string[] = [];
    for (const { file, text } of SOURCES) {
      // A dynamic import would give every export at once.
      if (/\bimport\s*\(/.test(text)) others.push(`${file}: import()`);
      for (const s of sourceOf(file, text).statements) {
        if (!ts.isImportDeclaration(s) && !ts.isExportDeclaration(s)) continue;
        const from = s.moduleSpecifier;
        if (from === undefined || !ts.isStringLiteral(from) || from.text !== INGEST) continue;
        const clause = ts.isImportDeclaration(s) ? s.importClause : s;
        const typeOnly = ts.isImportDeclaration(s)
          ? s.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
          : s.isTypeOnly;
        if (typeOnly) continue;
        const named = ts.isImportDeclaration(s) ? s.importClause?.namedBindings : s.exportClause;
        if (
          clause === undefined ||
          named === undefined ||
          !(ts.isNamedImports(named) || ts.isNamedExports(named))
        ) {
          others.push(`${file}: everything`);
          continue;
        }
        for (const e of named.elements) {
          const name = (e.propertyName ?? e.name).text;
          if (!e.isTypeOnly && name !== "storedRecords" && name !== "storedImportedTo")
            others.push(`${file}: ${name}`);
        }
      }
    }
    expect(others).toEqual([]);
  });
});
