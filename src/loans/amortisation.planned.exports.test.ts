// T037 loans: the types and signatures of § Extra payments and payment holidays (criterion B16) and the
// value of DEFAULT_SCHEDULE_PLAN (criterion B15), as in src/loans/SPEC.md. The type checks are made by
// the type checker (`pnpm typecheck`), so they pass against the interface stubs too and guard the
// implementation. The runtime exports and the allowed imports are checked in
// amortisation.exports.test.ts (A16, amended by M13, N10, K17 and B16), whose source checks cover every
// file of the module.
import { describe, expect, it } from "vitest";
import type { Money, MoneyResult, Rate } from "../core/index.js";
import type {
  AfterExtra,
  AfterHoliday,
  ExtraPayment,
  HolidayKind,
  LoanConventions,
  LoanTerms,
  LoanTermsError,
  PaymentHoliday,
  plannedAmortisationSchedule,
  PlannedScheduleRow,
  plannedScheduleFromPayment,
  RateChange,
  SchedulePlan,
  ScheduleRow,
} from "./index.js";
import { DEFAULT_SCHEDULE_PLAN } from "./index.js";

// True only for identical types, readonly and optional modifiers included.
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- T defers the comparison
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

describe("B16 the exported T037 types and signatures are exactly those of the SPEC (checked by the type checker)", () => {
  it("ExtraPayment is a row and an amount", () => {
    const extra: Equal<ExtraPayment, { readonly row: number; readonly amount: Money }> = true;
    expect(extra).toBe(true);
  });

  it("HolidayKind is principal or full; AfterExtra is keep-term or keep-payment; AfterHoliday is extend or keep-end", () => {
    const kind: Equal<HolidayKind, "principal" | "full"> = true;
    const afterExtra: Equal<AfterExtra, "keep-term" | "keep-payment"> = true;
    const afterHoliday: Equal<AfterHoliday, "extend" | "keep-end"> = true;
    expect([kind, afterExtra, afterHoliday]).toEqual([true, true, true]);
  });

  it("PaymentHoliday is fromRow, toRow and kind", () => {
    const holiday: Equal<
      PaymentHoliday,
      { readonly fromRow: number; readonly toRow: number; readonly kind: HolidayKind }
    > = true;
    expect(holiday).toBe(true);
  });

  it("SchedulePlan has the changes, extras, holidays and the two options, all readonly", () => {
    const p: Equal<
      SchedulePlan,
      {
        readonly changes: readonly RateChange[];
        readonly extras: readonly ExtraPayment[];
        readonly holidays: readonly PaymentHoliday[];
        readonly afterExtra: AfterExtra;
        readonly afterHoliday: AfterHoliday;
      }
    > = true;
    expect(p).toBe(true);
  });

  it("PlannedScheduleRow is ScheduleRow plus extra, capitalised and holiday", () => {
    const added: Equal<
      Omit<PlannedScheduleRow, keyof ScheduleRow>,
      {
        readonly extra: Money;
        readonly capitalised: Money;
        readonly holiday: HolidayKind | null;
      }
    > = true;
    const base: Equal<Pick<PlannedScheduleRow, keyof ScheduleRow>, ScheduleRow> = true;
    expect([added, base]).toEqual([true, true]);
  });

  it("DEFAULT_SCHEDULE_PLAN is a SchedulePlan", () => {
    const value: Equal<typeof DEFAULT_SCHEDULE_PLAN, SchedulePlan> = true;
    expect(value).toBe(true);
  });

  it("plannedAmortisationSchedule(terms, plan, conventions?) and plannedScheduleFromPayment(balance, annualRate, payment, feePerPayment, plan, conventions?)", () => {
    const term: Equal<
      typeof plannedAmortisationSchedule,
      (
        terms: LoanTerms,
        plan: SchedulePlan,
        conventions?: LoanConventions,
      ) => MoneyResult<readonly PlannedScheduleRow[], LoanTermsError>
    > = true;
    const payment: Equal<
      typeof plannedScheduleFromPayment,
      (
        balance: Money,
        annualRate: Rate,
        payment: Money,
        feePerPayment: Money,
        plan: SchedulePlan,
        conventions?: LoanConventions,
      ) => MoneyResult<readonly PlannedScheduleRow[], LoanTermsError>
    > = true;
    expect([term, payment]).toEqual([true, true]);
  });
});

describe("B15 DEFAULT_SCHEDULE_PLAN is the frozen empty plan", () => {
  it('deep-equals { changes: [], extras: [], holidays: [], afterExtra: "keep-term", afterHoliday: "extend" }', () => {
    expect(DEFAULT_SCHEDULE_PLAN).toStrictEqual({
      changes: [],
      extras: [],
      holidays: [],
      afterExtra: "keep-term",
      afterHoliday: "extend",
    });
  });

  it("the object and its three arrays are frozen", () => {
    expect(Object.isFrozen(DEFAULT_SCHEDULE_PLAN), "the plan").toBe(true);
    for (const name of ["changes", "extras", "holidays"] as const) {
      const list: unknown = DEFAULT_SCHEDULE_PLAN[name];
      expect(Array.isArray(list), `${name} is an array`).toBe(true);
      expect(Object.isFrozen(list), `${name} is frozen`).toBe(true);
    }
  });
});
