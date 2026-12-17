// T033 loans, criterion M13: the types ScheduleInput and ScheduleInputError and the signature of
// scheduleInputFromConfig are as in src/loans/SPEC.md § Schedule input from config. The checks are made
// by the type checker (`pnpm typecheck`), so they pass against the interface stubs too and guard the
// implementation. The runtime exports and the allowed imports are checked in
// amortisation.exports.test.ts (A16, amended by M13), whose source checks cover every file of the module.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { Money, MoneyResult, Rate } from "../core/index.js";
import type {
  LoanConventions,
  LoanTerms,
  ScheduleInput,
  ScheduleInputError,
  scheduleInputFromConfig,
} from "./index.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("M13: the exported types are exactly those of the SPEC (checked by the type checker)", () => {
  it("ScheduleInput has the two forms term and payment", () => {
    const term: Equal<
      Extract<ScheduleInput, { kind: "term" }>,
      { readonly kind: "term"; readonly terms: LoanTerms; readonly conventions: LoanConventions }
    > = true;
    const payment: Equal<
      Extract<ScheduleInput, { kind: "payment" }>,
      {
        readonly kind: "payment";
        readonly balance: Money;
        readonly annualRate: Rate;
        readonly payment: Money;
        readonly feePerPayment: Money;
        readonly conventions: LoanConventions;
      }
    > = true;
    const kinds: Equal<ScheduleInput["kind"], "term" | "payment"> = true;
    expect([term, payment, kinds]).toEqual([true, true, true]);
  });

  it("ScheduleInputError is invalid-input with one of three fields, or term-ended", () => {
    const error: Equal<
      ScheduleInputError,
      | { readonly kind: "invalid-input"; readonly field: "balance" | "annualRate" | "asOf" }
      | { readonly kind: "term-ended" }
    > = true;
    expect(error).toBe(true);
  });

  it("scheduleInputFromConfig takes (loan, balance, annualRate, asOf) and returns a MoneyResult", () => {
    const parameters: Equal<
      Parameters<typeof scheduleInputFromConfig>,
      [loan: LoanConfig, balance: Money, annualRate: Rate, asOf: IsoDate]
    > = true;
    const result: Equal<
      ReturnType<typeof scheduleInputFromConfig>,
      MoneyResult<ScheduleInput, ScheduleInputError>
    > = true;
    expect([parameters, result]).toEqual([true, true]);
  });
});
