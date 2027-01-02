// T143 loans, criterion MB1: the names that src/loans/index.ts exports, types included, and the types and
// signatures of src/loans/SPEC.md § Monthly balances. The type checks are made by the type checker
// (`pnpm typecheck`). The runtime exports, the allowed imports and the rest of A16 are checked in
// amortisation.exports.test.ts, whose source checks cover every file of the module.
// T147 (criterion LP1) amended the list of all names: it also holds the four functions and nine types of
// § Payment detection. Their types and signatures are checked in payment-detection.exports.test.ts.
// T165 (criterion YC1) amended it again: checkLoanYear and the eight types of § Year-end check, which are
// checked in year-end-check.exports.test.ts.
// T212 (criterion DL1) amended it again: loanPaymentDays of § Planned payment days, whose signature is
// checked in planned-payment-days.exports.test.ts.
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { Money, MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type {
  compareLoanBalances,
  createLoanBalance,
  latestLoanBalance,
  LoanBalance,
  LoanBalanceComparison,
  LoanBalanceDocument,
  LoanBalanceInputError,
  LoanScheduleError,
  RateStep,
  readLoanBalances,
  yearEndLoanBalance,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** Every name that the index exports, types included; "*" for a star export. */
function exportedNames(): string[] {
  const file = "src/loans/index.ts";
  const text = readFileSync(repoPath(file), "utf8");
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
  return names;
}

describe("MB1, LP1, YC1, DL1 src/loans/index.ts exports the names of B16, § Monthly balances, § Payment detection, § Year-end check and § Planned payment days, and nothing else", () => {
  it("exports exactly the 23 runtime names and the 42 types", () => {
    const before = [
      ...["AfterExtra", "AfterHoliday", "Amortisation", "CarriedRate", "ExtraPayment"],
      ...["HolidayKind", "LoanConventions", "LoanRateError", "LoanSchedule", "LoanScheduleError"],
      ...["LoanTerms", "LoanTermsError", "PaymentHoliday", "PlannedScheduleRow", "RateChange"],
      ...["RateStep", "ResolvedRate", "ScheduleInput", "ScheduleInputError", "SchedulePlan"],
      ...["ScheduleRow", "DEFAULT_LOAN_CONVENTIONS", "DEFAULT_SCHEDULE_PLAN"],
      ...["amortisationSchedule", "amortisationScheduleWithRateChanges", "monthlyInterest"],
      ...["scheduleFromPayment", "scheduleFromPaymentWithRateChanges", "scheduleInputFromConfig"],
      ...["loanScheduleFromConfig", "resolveLoanRate", "plannedAmortisationSchedule"],
      "plannedScheduleFromPayment",
    ];
    const added = [
      ...["LoanBalance", "LoanBalanceComparison", "LoanBalanceDocument", "LoanBalanceInputError"],
      ...["createLoanBalance", "readLoanBalances", "latestLoanBalance", "yearEndLoanBalance"],
      "compareLoanBalances",
    ];
    const paymentDetection = [
      ...["LoanPaymentRecord", "LoanPaymentKind", "LoanPayment", "LoanMatcher"],
      ...["UnclearLoanRecord", "LoanPaymentMatches", "LoanPaymentDivision", "LoanDays"],
      ...["LoanPaymentTotals", "findLoanPayments", "divideLoanPayments", "missingLoanPayments"],
      "totalLoanPayments",
    ];
    const yearEndCheck = [
      ...["LoanYearFigures", "LoanYearPayments", "LoanYearInput", "LoanYearInputError"],
      ...["LoanYearGap", "LoanYearDebt", "LoanYearInterest", "LoanYearCheck", "checkLoanYear"],
    ];
    const plannedPaymentDays = ["loanPaymentDays"];
    expect(exportedNames().sort()).toEqual(
      [...before, ...added, ...paymentDetection, ...yearEndCheck, ...plannedPaymentDays].sort(),
    );
  });
});

describe("MB1 the four types are exactly those of the SPEC (checked by the type checker)", () => {
  it("LoanBalanceDocument has version 1, loanId, day and a balance that can be null", () => {
    const document: Equal<
      LoanBalanceDocument,
      {
        readonly version: 1;
        readonly loanId: string;
        readonly day: IsoDate;
        readonly balance: Money | null;
      }
    > = true;
    expect(document).toBe(true);
  });

  it("LoanBalance has loanId, day and balance", () => {
    const balance: Equal<
      LoanBalance,
      { readonly loanId: string; readonly day: IsoDate; readonly balance: Money }
    > = true;
    expect(balance).toBe(true);
  });

  it("LoanBalanceInputError is invalid-input of balance or day, or day-in-future", () => {
    const error: Equal<
      LoanBalanceInputError,
      | { readonly kind: "invalid-input"; readonly field: "balance" | "day" }
      | { readonly kind: "day-in-future" }
    > = true;
    expect(error).toBe(true);
  });

  it("LoanBalanceComparison is first, no-forecast or compared, each with its fields", () => {
    const comparison: Equal<
      LoanBalanceComparison,
      | { readonly kind: "first"; readonly balance: LoanBalance }
      | {
          readonly kind: "no-forecast";
          readonly balance: LoanBalance;
          readonly from: LoanBalance;
          readonly error: LoanScheduleError;
        }
      | {
          readonly kind: "compared";
          readonly balance: LoanBalance;
          readonly from: LoanBalance;
          readonly rows: number;
          readonly expected: Money;
          readonly difference: Money;
          readonly large: boolean;
          readonly rateSteps: readonly RateStep[];
        }
    > = true;
    expect(comparison).toBe(true);
  });
});

describe("MB1 the five signatures are exactly those of the SPEC (checked by the type checker)", () => {
  it("createLoanBalance takes (loan, day, balance, today) and returns a document or an input error", () => {
    const signature: Equal<
      typeof createLoanBalance,
      (
        loan: LoanConfig,
        day: IsoDate,
        balance: Money | null,
        today: IsoDate,
      ) => MoneyResult<LoanBalanceDocument, LoanBalanceInputError>
    > = true;
    expect(signature).toBe(true);
  });

  it("readLoanBalances takes (loan, documents) and returns the balances or stored-invalid", () => {
    const signature: Equal<
      typeof readLoanBalances,
      (
        loan: LoanConfig,
        documents: readonly unknown[],
      ) => MoneyResult<readonly LoanBalance[], { readonly kind: "stored-invalid" }>
    > = true;
    expect(signature).toBe(true);
  });

  it("latestLoanBalance takes (balances, day) and returns a balance or null", () => {
    const signature: Equal<
      typeof latestLoanBalance,
      (balances: readonly LoanBalance[], day: IsoDate) => LoanBalance | null
    > = true;
    expect(signature).toBe(true);
  });

  it("yearEndLoanBalance takes (loan, balances, year) and returns a balance or null", () => {
    const signature: Equal<
      typeof yearEndLoanBalance,
      (loan: LoanConfig, balances: readonly LoanBalance[], year: number) => LoanBalance | null
    > = true;
    expect(signature).toBe(true);
  });

  it("compareLoanBalances takes (loan, balances, facts) and returns a list of comparisons", () => {
    const signature: Equal<
      typeof compareLoanBalances,
      (
        loan: LoanConfig,
        balances: readonly LoanBalance[],
        facts: FactIndex,
      ) => readonly LoanBalanceComparison[]
    > = true;
    expect(signature).toBe(true);
  });
});
