// Types of the loans API (SPEC.md § Public API): Amortisation (T012, amended in T017), Schedule
// input from config (T033), Schedule from config (T034), Rate changes within a schedule (T035),
// Extra payments and payment holidays (T037), Dated plan in the schedule from config (T040) and Monthly
// balances (T143).
import type { IsoDate, Money, Rate, RoundingMode } from "../core/index.js";
import type { Label } from "../facts/index.js";

/** How the principal is repaid: equal total payments (annuity) or equal principal parts (serial). */
export type Amortisation = "annuity" | "serial";

/** Terms of a loan from now on. `annualRate` is a factor (6 % is the Rate 0.06), never negative. */
export type LoanTerms = {
  readonly principal: Money; // balance to repay, ≥ 0
  readonly annualRate: Rate; // nominal yearly rate as a factor, ≥ 0
  readonly termMonths: number; // integer ≥ 1, ≤ conventions.maxRows
  readonly amortisation: Amortisation;
  readonly feePerPayment: Money; // charged on every row, ≥ 0; does not reduce the balance
};

/** One payment; `payment` = interest + principal (fee excluded). `index` is 1-based. */
export type ScheduleRow = {
  readonly index: number;
  readonly payment: Money;
  readonly interest: Money;
  readonly principal: Money;
  readonly fee: Money;
  readonly balanceAfter: Money;
};

/** Per-loan calculation conventions; lenders may differ, so they come from config. */
export type LoanConventions = {
  readonly interestRounding: RoundingMode; // rounding of each row's interest to whole øre
  readonly maxRows: number; // integer ≥ 1: longest schedule produced
};

/** Why no schedule could be built. `field` names the first invalid input (see Rules). */
export type LoanTermsError =
  { readonly kind: "invalid-terms"; readonly field: string } | { readonly kind: "payment-too-low" };

/** What to pass to the schedule functions: `term` → `amortisationSchedule`, `payment` → `scheduleFromPayment`. */
export type ScheduleInput =
  | { readonly kind: "term"; readonly terms: LoanTerms; readonly conventions: LoanConventions }
  | {
      readonly kind: "payment";
      readonly balance: Money;
      readonly annualRate: Rate;
      readonly payment: Money; // interest + principal, fee excluded
      readonly feePerPayment: Money;
      readonly conventions: LoanConventions;
    };

/** Why a loan could not be mapped. `term-ended`: every planned payment day has passed, but a balance remains. */
export type ScheduleInputError =
  | { readonly kind: "invalid-input"; readonly field: "balance" | "annualRate" | "asOf" }
  | { readonly kind: "term-ended" };

// ---- Schedule from config (T034) ----

/** A yearly rate (a factor) and where it came from. `label` is the fact's label as stored. */
export type ResolvedRate =
  | { readonly source: "config"; readonly annualRate: Rate }
  | {
      readonly source: "fact";
      readonly annualRate: Rate;
      readonly factId: string;
      readonly label: Label;
    };

/** Why no rate could be resolved. `prefix` is `rate.fact_prefix`; `factId` is the fact that was found. */
export type LoanRateError =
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
    };

/** (T034, amended by T035, T036 and T040) A loan's schedule, with row 1's rate, the mapped input, the rate steps and the rows. */
export type LoanSchedule = {
  readonly rate: ResolvedRate; // row 1's rate, as in T034
  readonly input: ScheduleInput; // as in T034: built with row 1's rate
  readonly rateSteps: readonly RateStep[]; // T035; required since T036, always set by loanScheduleFromConfig
  readonly rows: readonly PlannedScheduleRow[]; // T040: the loan's dated extras and holidays applied
};

/** Every way `loanScheduleFromConfig` can fail without throwing. */
export type LoanScheduleError = LoanRateError | ScheduleInputError | LoanTermsError;

// ---- Rate changes within a schedule (T035) ----

/** A yearly rate (a factor, ≥ 0) that applies from row `fromRow` (1-based, ≥ 2) until the next change. */
export type RateChange = { readonly fromRow: number; readonly annualRate: Rate };

/** Why a row kept the previous row's rate: no period covers its rate date, or the covering fact is not usable. */
export type CarriedRate =
  | { readonly reason: "no-period" }
  | {
      readonly reason: "unknown-value" | "unit-mismatch" | "negative-value";
      readonly factId: string;
    };

/** The rate used from row `fromRow` until the next step. `carried` is null when the rate was found for these rows. */
export type RateStep = {
  readonly fromRow: number;
  readonly rate: ResolvedRate;
  readonly carried: CarriedRate | null;
};

// ---- Extra payments and payment holidays (T037) ----

/** An extra principal payment of `amount` (> 0) on row `row` (1-based), paid after that row's regular payment. */
export type ExtraPayment = { readonly row: number; readonly amount: Money };

/** `principal`: interest and fee are paid, no principal. `full`: only the fee is paid; the interest is added to the balance. */
export type HolidayKind = "principal" | "full";

/** A payment holiday of kind `kind` on rows `fromRow` to `toRow`, both included (1-based). */
export type PaymentHoliday = {
  readonly fromRow: number;
  readonly toRow: number;
  readonly kind: HolidayKind;
};

/** What a loan with a term keeps after an extra payment: its remaining term (lower payment) or its payment (shorter term). */
export type AfterExtra = "keep-term" | "keep-payment";

/** Whether holiday rows extend a loan with a term (`extend`) or the loan keeps its last row (`keep-end`). */
export type AfterHoliday = "extend" | "keep-end";

/** Rate changes, extras and holidays by row number, and the two term rules. */
export type SchedulePlan = {
  readonly changes: readonly RateChange[]; // as in T035
  readonly extras: readonly ExtraPayment[];
  readonly holidays: readonly PaymentHoliday[];
  readonly afterExtra: AfterExtra; // loans with a term only; validated, unused by the fixed payment
  readonly afterHoliday: AfterHoliday; // as afterExtra
};

/** A row of a planned schedule. `interest` is the interest paid on this row; `payment` = interest + principal as before. */
export type PlannedScheduleRow = ScheduleRow & {
  readonly extra: Money; // extra principal paid after the regular payment, ≥ 0
  readonly capitalised: Money; // interest added to the balance (full holiday), else 0
  readonly holiday: HolidayKind | null; // null on a regular row
};

// ---- Monthly balances (T143) ----

/** What is stored for one entry. `balance` is the debt on `day`, ≥ 0; null withdraws what was entered for `day`. */
export type LoanBalanceDocument = {
  readonly version: 1;
  readonly loanId: string;
  readonly day: IsoDate;
  readonly balance: Money | null;
};

/** The balance that counts for one loan on one day; ≥ 0, and 0 is a loan that is paid off. */
export type LoanBalance = {
  readonly loanId: string;
  readonly day: IsoDate;
  readonly balance: Money;
};

/** Why an entry is refused. It holds no value that was entered. */
export type LoanBalanceInputError =
  | { readonly kind: "invalid-input"; readonly field: "balance" | "day" }
  | { readonly kind: "day-in-future" };

/** One balance next to the forecast from the balance before it (`from`). */
export type LoanBalanceComparison =
  | { readonly kind: "first"; readonly balance: LoanBalance }
  | {
      readonly kind: "no-forecast";
      readonly balance: LoanBalance;
      readonly from: LoanBalance;
      readonly error: LoanScheduleError; // unchanged from loanScheduleFromConfig
    }
  | {
      readonly kind: "compared";
      readonly balance: LoanBalance;
      readonly from: LoanBalance;
      readonly rows: number; // schedule rows counted, ≥ 0
      readonly expected: Money; // what the forecast gives on balance.day, ≥ 0
      readonly difference: Money; // entered − expected; above 0: more debt than forecast
      readonly large: boolean; // |difference| is above the loan's tolerance
      readonly rateSteps: readonly RateStep[]; // the rate steps of the counted rows
    };
