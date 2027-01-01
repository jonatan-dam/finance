// T170 planner baseline: the types and the signature of src/planner-baseline/SPEC.md § Public API. The checks are
// made by the type checker (`pnpm typecheck`). The list of exported names and the allowed imports (PB12) are in
// planner-baseline.imports.test.ts.
import { describe, expect, it } from "vitest";
import type { InstanceConfig } from "../config/index.js";
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import type { IngestRecord } from "../ingest/index.js";
import type { ResolvedRate } from "../loans/index.js";
import type { Debt, Plan } from "../planner/index.js";
import type {
  AbsentItem,
  BaselineBuildError,
  BaselineInput,
  BaselineItem,
  BaselineList,
  BaselineMonths,
  BaselineNote,
  BaselineRest,
  buildBaseline,
  LoanDebt,
  LoanDebts,
  Month,
  NoDebtReason,
  RecordSum,
  RecordTotals,
  StoredAccount,
  StoredBaseline,
} from "./index.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("§ Public API: the input types are exactly those of the SPEC (checked by the type checker)", () => {
  it("StoredAccount, LoanDebt, NoDebtReason and LoanDebts", () => {
    const account: Equal<
      StoredAccount,
      {
        readonly accountId: string;
        readonly importedTo: IsoDate | null;
        readonly records: readonly IngestRecord[];
      }
    > = true;
    const debt: Equal<
      LoanDebt,
      { readonly debt: Debt; readonly balanceDay: IsoDate; readonly rate: ResolvedRate }
    > = true;
    const reason: Equal<
      NoDebtReason,
      "no-balance" | "paid-off" | "no-rate" | "term-ended" | "no-schedule"
    > = true;
    const debts: Equal<
      LoanDebts,
      {
        readonly debts: readonly LoanDebt[];
        readonly absent: readonly { readonly loanId: string; readonly reason: NoDebtReason }[];
      }
    > = true;
    expect([account, debt, reason, debts]).toEqual([true, true, true, true]);
  });

  it("BaselineInput has the config, the accounts, the debts, the part by hand and the day", () => {
    const input: Equal<
      BaselineInput,
      {
        readonly config: InstanceConfig;
        readonly accounts: readonly StoredAccount[];
        readonly debts: LoanDebts;
        readonly manual: Plan;
        readonly today: IsoDate;
      }
    > = true;
    expect(input).toBe(true);
  });
});

describe("§ Public API: the result types are exactly those of the SPEC (checked by the type checker)", () => {
  it("Month, BaselineMonths, RecordTotals and RecordSum", () => {
    const month: Equal<Month, string> = true;
    const months: Equal<
      BaselineMonths,
      | { readonly kind: "counted"; readonly months: readonly Month[]; readonly wanted: number }
      | { readonly kind: "none"; readonly reason: "no-account" | "not-imported" | "no-whole-month" }
    > = true;
    const totals: Equal<
      RecordTotals,
      {
        readonly months: readonly Month[];
        readonly totals: readonly Money[];
        readonly records: number;
      }
    > = true;
    const sum: Equal<RecordSum, { readonly records: number; readonly amount: Money }> = true;
    expect([month, months, totals, sum]).toEqual([true, true, true, true]);
  });

  it("BaselineNote, BaselineList and BaselineItem with its three origins", () => {
    const note: Equal<
      BaselineNote,
      "no-records" | "none-in-newest-month" | "raised-to-zero" | "fits-several"
    > = true;
    const list: Equal<
      BaselineList,
      "incomes" | "debts" | "fixedCosts" | "categories" | "borrowers"
    > = true;
    const item: Equal<
      BaselineItem,
      {
        readonly list: BaselineList;
        readonly id: string;
        readonly origin:
          | { readonly kind: "manual"; readonly stored: RecordTotals | null }
          | {
              readonly kind: "records";
              readonly stored: RecordTotals;
              readonly monthly: "average" | "newest" | "each-month";
            }
          | { readonly kind: "loan"; readonly balanceDay: IsoDate; readonly rate: ResolvedRate };
        readonly notes: readonly BaselineNote[];
      }
    > = true;
    expect([note, list, item]).toEqual([true, true, true]);
  });

  it("AbsentItem is a debt with a NoDebtReason, or a rule with no-months or only-special-months", () => {
    const absent: Equal<
      AbsentItem,
      | { readonly list: "debts"; readonly id: string; readonly reason: NoDebtReason }
      | {
          readonly list: "incomes" | "fixedCosts" | "categories";
          readonly id: string;
          readonly reason: "no-months" | "only-special-months";
        }
    > = true;
    expect(absent).toBe(true);
  });

  it("BaselineRest and StoredBaseline", () => {
    const rest: Equal<
      BaselineRest,
      {
        readonly transfers: RecordSum & { readonly fitsRule: number };
        readonly loanPayments: RecordSum;
        readonly moneyIn: readonly Money[];
        readonly doubtful: readonly (RecordSum & {
          readonly reason: "unclear-loan" | "loan-without-debt" | "ambiguous-transfer";
        })[];
      }
    > = true;
    const baseline: Equal<
      StoredBaseline,
      {
        readonly plan: Plan;
        readonly months: BaselineMonths;
        readonly items: readonly BaselineItem[];
        readonly absent: readonly AbsentItem[];
        readonly historyMonths: number | null;
        readonly rest: BaselineRest | null;
      }
    > = true;
    expect([rest, baseline]).toEqual([true, true]);
  });

  it("BaselineBuildError has three kinds, and only manual-history-empty names an id", () => {
    const error: Equal<
      BaselineBuildError,
      | { readonly kind: "reserved-id" }
      | { readonly kind: "manual-history-empty"; readonly id: string }
      | { readonly kind: "amount-out-of-range" }
    > = true;
    expect(error).toBe(true);
  });
});

describe("§ Public API: the signature is exactly that of the SPEC (checked by the type checker)", () => {
  it("buildBaseline takes the input and returns the baseline or a build error", () => {
    const signature: Equal<
      typeof buildBaseline,
      (input: BaselineInput) => MoneyResult<StoredBaseline, BaselineBuildError>
    > = true;
    expect(signature).toBe(true);
  });
});
