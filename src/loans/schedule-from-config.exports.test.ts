// T034 loans, criterion N10: the types ResolvedRate, LoanRateError, LoanSchedule and LoanScheduleError
// and the signatures of resolveLoanRate and loanScheduleFromConfig are as in src/loans/SPEC.md
// § Schedule from config. The checks are made by the type checker (`pnpm typecheck`), so they pass
// against the interface stubs too and guard the implementation. The runtime exports and the allowed
// imports are checked in amortisation.exports.test.ts (A16, amended by M13 and N10), whose source checks
// cover every file of the module.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig, LoanRate } from "../config/index.js";
import type { Money, MoneyResult, Rate } from "../core/index.js";
import type { FactIndex, Label } from "../facts/index.js";
import type {
  LoanRateError,
  LoanSchedule,
  LoanScheduleError,
  LoanTermsError,
  loanScheduleFromConfig,
  RateStep,
  ResolvedRate,
  resolveLoanRate,
  ScheduleInputError,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("N10: the exported types are exactly those of the SPEC (checked by the type checker)", () => {
  it("ResolvedRate is a config rate, or a fact rate with factId and label", () => {
    const resolved: Equal<
      ResolvedRate,
      | { readonly source: "config"; readonly annualRate: Rate }
      | {
          readonly source: "fact";
          readonly annualRate: Rate;
          readonly factId: string;
          readonly label: Label;
        }
    > = true;
    expect(resolved).toBe(true);
  });

  it("LoanRateError is invalid-input asOf, or rate-unavailable with its reason, prefix and (for two reasons) factId", () => {
    const error: Equal<
      LoanRateError,
      | { readonly kind: "invalid-input"; readonly field: "asOf" }
      | {
          readonly kind: "rate-unavailable";
          readonly reason: "unknown-series" | "no-period";
          readonly prefix: string;
        }
      | {
          readonly kind: "rate-unavailable";
          readonly reason: "unknown-value" | "unit-mismatch";
          readonly prefix: string;
          readonly factId: string;
        }
    > = true;
    expect(error).toBe(true);
  });

  // Amended by T035 (K16/K17): LoanSchedule gains rateSteps. Amended by T036 (R1): the field is
  // required, readonly and of type readonly RateStep[]; the Pick check fails to compile if it is
  // optional, writable or of another type. That the field is set at run time is checked by K14.
  // Amended by T040 (D14, D17): `rows` is `readonly PlannedScheduleRow[]` in the Omit check. That check
  // is compiled at test time (tests/helpers/type-check.ts), so the type check of the module still passes
  // while the code type is the T035 one, and this test fails until types.ts follows the SPEC.
  it("LoanSchedule has the rate, the input, the rows and (T035) rateSteps", () => {
    const schedule = typeErrors(
      "src/loans/t040-loan-schedule.virtual.ts",
      `import type { LoanSchedule, PlannedScheduleRow, ResolvedRate, ScheduleInput } from "./index.js";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const schedule: Equal<
  Omit<LoanSchedule, "rateSteps">,
  {
    readonly rate: ResolvedRate;
    readonly input: ScheduleInput;
    readonly rows: readonly PlannedScheduleRow[];
  }
> = true;
export { schedule };
`,
    );
    const steps: Equal<
      Pick<LoanSchedule, "rateSteps">,
      { readonly rateSteps: readonly RateStep[] }
    > = true;
    expect([schedule, steps]).toEqual([[], true]);
  }, 60_000);

  it("LoanScheduleError is the union of the rate, mapping and schedule errors, with five kinds", () => {
    const union: Equal<LoanScheduleError, LoanRateError | ScheduleInputError | LoanTermsError> =
      true;
    const kinds: Equal<
      LoanScheduleError["kind"],
      "invalid-input" | "rate-unavailable" | "term-ended" | "invalid-terms" | "payment-too-low"
    > = true;
    expect([union, kinds]).toEqual([true, true]);
  });

  it("resolveLoanRate takes (rate, asOf, facts) and returns a MoneyResult", () => {
    const parameters: Equal<
      Parameters<typeof resolveLoanRate>,
      [rate: LoanRate, asOf: IsoDate, facts: FactIndex]
    > = true;
    const result: Equal<
      ReturnType<typeof resolveLoanRate>,
      MoneyResult<ResolvedRate, LoanRateError>
    > = true;
    expect([parameters, result]).toEqual([true, true]);
  });

  it("loanScheduleFromConfig takes (loan, balance, asOf, facts) and returns a MoneyResult", () => {
    const parameters: Equal<
      Parameters<typeof loanScheduleFromConfig>,
      [loan: LoanConfig, balance: Money, asOf: IsoDate, facts: FactIndex]
    > = true;
    const result: Equal<
      ReturnType<typeof loanScheduleFromConfig>,
      MoneyResult<LoanSchedule, LoanScheduleError>
    > = true;
    expect([parameters, result]).toEqual([true, true]);
  });
});
