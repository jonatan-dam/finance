// T100 tax-card gap: what src/tax/index.ts exports, the types of the SPEC, and no I/O (src/tax/SPEC.md § Tax-card gap;
// acceptance criterion TG1). The rules of T003 for imports, I/O and literals are checked for every source file of the
// module, so also for the new code, in withholding.boundaries.test.ts.
import { readFileSync } from "node:fs";
import ts from "typescript";
import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { TaxConfig } from "../config/index.js";
import type { Money } from "../core/index.js";
import type { FactsData } from "../facts/index.js";
import type { TaxCardGap, TaxCardGapUnknown } from "./index.js";

const fsCalls = vi.hoisted(() => [] as string[]);

// Every function of node:fs is wrapped to record its name, then calls the real one.
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const wrapped: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(real)) {
    wrapped[name] =
      typeof value === "function" && /^[a-z]/.test(name)
        ? (...args: unknown[]) => {
            fsCalls.push(name);
            return (value as (...a: unknown[]) => unknown)(...args);
          }
        : value;
  }
  return { ...wrapped, default: wrapped };
});

// Loaded after the mock, so that their file reads are recorded.
const { taxCardGap } = await import("./index.js");
const h = await import("../../tests/helpers/tax-card-gap.js");
const { repoPath } = await import("../../tests/helpers/json.js");

beforeEach(() => {
  fsCalls.length = 0;
});

/** Every name that `src/tax/index.ts` exports, types included; "*" for a star export. */
function exportedNames(): string[] {
  const file = repoPath("src/tax/index.ts");
  const text = readFileSync(file, "utf8");
  const names: string[] = [];
  for (const s of ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true).statements) {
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

describe("TG1 src/tax/index.ts exports the names of the tax-card gap next to the Withholding names", () => {
  it("exactly fourteen types and seven functions", () => {
    expect(exportedNames()).toEqual([
      "HolidayPayRule",
      "Month",
      "MonthRule",
      "MonthWithholding",
      "PayPeriod",
      "TableParseError",
      "TaxCardGap",
      "TaxCardGapUnknown",
      "Withholding",
      "WithholdingBasis",
      "WithholdingCard",
      "WithholdingError",
      "WithholdingRules",
      "WithholdingTables",
      "cardFromConfig",
      "monthWithholding",
      "parseWithholdingTables",
      "periodWithholding",
      "taxCardGap",
      "withholdingRules",
      "yearWithholding",
    ]);
  });

  it("the function and the two types are those of the SPEC (checked by the type checker)", () => {
    expectTypeOf(taxCardGap).toEqualTypeOf<
      (
        data: FactsData,
        tax: Pick<
          TaxConfig,
          "income_year" | "finnmark_zone" | "card_interest_ore" | "expected_interest_ore"
        >,
      ) => TaxCardGap
    >();
    expectTypeOf<TaxCardGapUnknown>().toEqualTypeOf<
      | { readonly kind: "no-card-interest" }
      | { readonly kind: "no-expected-interest" }
      | { readonly kind: "missing-year" }
      | { readonly kind: "proposal-year" }
      | { readonly kind: "unknown-value"; readonly source: string }
    >();
    expectTypeOf<TaxCardGap>().toEqualTypeOf<
      | {
          readonly kind: "gap";
          readonly year: number;
          readonly cardInterest: Money;
          readonly expectedInterest: Money;
          readonly gap: Money;
          readonly sources: readonly string[];
        }
      | { readonly kind: "unknown"; readonly year: number; readonly reason: TaxCardGapUnknown }
    >();
  });
});

describe("TG1 taxCardGap does no I/O", () => {
  it("a gap and an unknown result make no node:fs call", () => {
    const data = h.dataOf();
    // The helper reads its fixtures from files, so this shows that calls are recorded.
    expect(fsCalls.length).toBeGreaterThan(0);
    fsCalls.length = 0;
    const kinds = [
      taxCardGap(data, h.settings(1_000, 2_000)).kind,
      taxCardGap(data, h.settings(1_000, 2_000, { income_year: h.YEAR + 1 })).kind,
    ];
    expect(fsCalls).toEqual([]);
    expect(kinds).toEqual(["gap", "unknown"]);
  });
});
