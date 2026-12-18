// Shared helpers for the tests of the dated plan in the schedule from config
// (src/loans/schedule-from-config.dated-plan*.test.ts and schedule-input.past-holidays.test.ts, T040).
// The reference functions follow src/loans/SPEC.md § Dated plan in the schedule from config directly:
// they list the rows' payment days one by one and map each dated entry to rows by comparing calendar
// days. They are test oracles, not the implementation. Loans C, AC(r, n) and CH are the SPEC's synthetic
// loans. Every value is invented.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type {
  ExtraPaymentConfig,
  IsoDate,
  LoanConfig,
  PaymentHolidayConfig,
} from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type { AfterExtra, AfterHoliday, HolidayKind } from "../../src/loans/index.js";
import { bpRate, m, pct } from "./loans.js";
import { LOAN_A } from "./index-fy.js";
import { LOAN_F } from "./schedule-from-config.js";

// ---- Synthetic loans (SPEC § Synthetic examples, Dated plan in the schedule from config) ----

/** Loan C: Loan F with the config rate 12 % (serial, 12 months from 2030-01-01, payment day 20, no fee). */
export const LOAN_C: LoanConfig = {
  ...LOAN_F,
  id: "loan-c",
  rate: { source: "config", value: pct("12") },
};

/** Loan AC(r, n): Loan A (annuity, no fixed payment) with the config rate of `bp` basis points and term_months n. */
export function loanAC(bp: number, termMonths: number): LoanConfig {
  return {
    ...LOAN_A,
    id: "loan-ac",
    rate: { source: "config", value: bpRate(bp) },
    term_months: termMonths,
  };
}

/** The dated fields of a loan, as the SPEC writes them; absent fields keep the loan's value. */
export type DatedFields = {
  readonly extras?: readonly ExtraPaymentConfig[];
  readonly holidays?: readonly PaymentHolidayConfig[];
  readonly afterExtra?: AfterExtra;
  readonly afterHoliday?: AfterHoliday;
};

/** `loan` with the given dated entries and options. */
export function withDated(loan: LoanConfig, fields: DatedFields): LoanConfig {
  return {
    ...loan,
    extra_payments: fields.extras ?? loan.extra_payments,
    payment_holidays: fields.holidays ?? loan.payment_holidays,
    after_extra_payment: fields.afterExtra ?? loan.after_extra_payment,
    after_payment_holiday: fields.afterHoliday ?? loan.after_payment_holiday,
  };
}

/** An extra written `date: amount` in the SPEC. */
export function extra(date: IsoDate, amount: number): ExtraPaymentConfig {
  return { date, amount_ore: m(amount) };
}

/** A holiday written `from..to kind` in the SPEC. */
export function holiday(from: IsoDate, to: IsoDate, kind: HolidayKind): PaymentHolidayConfig {
  return { from, to, kind };
}

/** Loan CH: Loan C with holiday 2030-03-01..2030-05-31 principal (E14–E16, table P). */
export function loanCH(afterHoliday: AfterHoliday, kind: HolidayKind = "principal"): LoanConfig {
  return withDated(LOAN_C, {
    holidays: [holiday("2030-03-01", "2030-05-31", kind)],
    afterHoliday,
  });
}

/** A deep copy of `loan` with the loan, its lists and their entries frozen, as config returns them. */
export function frozenLoan(loan: LoanConfig): LoanConfig {
  return Object.freeze({
    ...loan,
    extra_payments: Object.freeze(loan.extra_payments.map((e) => Object.freeze({ ...e }))),
    payment_holidays: Object.freeze(loan.payment_holidays.map((h) => Object.freeze({ ...h }))),
  });
}

// The reference functions live in tests/helpers/dated-plan-reference.ts (no import cycle with
// composeReference); they are re-exported here for the tests.
export {
  holidayKindOn,
  insideHoliday,
  paymentDaysOf,
  plannedExtraOn,
  referenceDatedPlan,
  referenceRemainingWithHolidays,
  rowBound,
} from "./dated-plan-reference.js";
