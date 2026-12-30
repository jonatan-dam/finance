// Types of the loans API (SPEC.md § Public API): Amortisation (T012, amended in T017), Schedule
// input from config (T033), Schedule from config (T034), Rate changes within a schedule (T035),
// Extra payments and payment holidays (T037), Dated plan in the schedule from config (T040), Monthly
// balances (T143), Payment detection (T147) and Year-end check (T165).
import type { LoanConfig } from "../config/index.js";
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

// ---- Payment detection (T147) ----

/** What detection reads of a stored record. An `IngestRecord` (src/ingest) can be passed as it is. */
export type LoanPaymentRecord = {
  readonly accountId: string;
  readonly id: string;
  readonly status: "pending" | "booked" | "vanished";
  readonly bookingDate: IsoDate | null;
  /** Signed øre; negative is money out of the account. */
  readonly amount: Money;
  readonly description: string;
  readonly fields: Readonly<Record<string, string | null>>;
};

/** Money that went to the lender (`payment`) or came back from it (`return`). */
export type LoanPaymentKind = "payment" | "return";

/** One record that fits the rules of exactly one loan. */
export type LoanPayment = {
  readonly loanId: string;
  readonly accountId: string;
  readonly recordId: string;
  readonly kind: LoanPaymentKind;
  readonly day: IsoDate; // the booking date
  readonly dueDay: IsoDate; // the planned payment day that `day` is nearest to
  readonly amount: Money; // > 0 for both kinds
};

/** The rules that `loans[].detection` can hold. */
export type LoanMatcher = "payee_account" | "kid" | "payee_name_contains";

/** One record that may belong to a loan. `notFound` lists the loan's rules that the record holds nothing for; it is empty for every candidate when several loans fit completely. */
export type UnclearLoanRecord = {
  readonly accountId: string;
  readonly recordId: string;
  readonly kind: LoanPaymentKind;
  readonly day: IsoDate;
  readonly amount: Money; // > 0 for both kinds
  readonly candidates: readonly {
    readonly loanId: string;
    readonly notFound: readonly LoanMatcher[];
  }[];
};

/** The result of detection. A record that is in neither list has nothing to do with a loan. */
export type LoanPaymentMatches = {
  readonly payments: readonly LoanPayment[];
  readonly unclear: readonly UnclearLoanRecord[];
};

/** One payment with its estimated parts, or why it has none. */
export type LoanPaymentDivision =
  | {
      readonly kind: "estimated";
      readonly payment: LoanPayment;
      readonly from: LoanBalance; // the entered balance that the estimate starts from
      readonly fee: Money; // each part ≥ 0; the three add up to payment.amount
      readonly interest: Money;
      readonly principal: Money;
      readonly balanceAfter: Money; // estimated, ≥ 0
    }
  | {
      readonly kind: "not-divided";
      readonly payment: LoanPayment;
      readonly reason: "no-balance" | "no-rate" | "after-return" | "above-balance";
    }
  | { readonly kind: "return"; readonly payment: LoanPayment };

/** A range of days, both included. */
export type LoanDays = { readonly from: IsoDate; readonly to: IsoDate };

/** The payments of one loan in a range of days. `paid` = fee + interest + principal + undivided. */
export type LoanPaymentTotals = {
  readonly paid: Money;
  readonly fee: Money;
  readonly interest: Money;
  readonly principal: Money;
  readonly undivided: Money; // payments without an estimate
  readonly returned: Money; // money that came back; not subtracted from anything
  readonly unclear: number; // records that may belong to this loan; not in any amount
};

// ---- Year-end check (T165) ----

/** What the tax return shows for the checked loans together; each ≥ 0, or null when the user does not have it. */
export type LoanYearFigures = { readonly debt: Money | null; readonly interest: Money | null };

/** What the stored records say about one loan, or why they say nothing. */
export type LoanYearPayments =
  | {
      readonly kind: "read";
      readonly divisions: readonly LoanPaymentDivision[]; // all of divideLoanPayments, of every year
      readonly unclear: readonly UnclearLoanRecord[];
      readonly days: LoanDays | null; // the days that the records cover; null when there are none
    }
  | { readonly kind: "unknown"; readonly reason: "not-imported" | "not-readable" };

/** One of the loans that the figures are for. */
export type LoanYearInput = {
  readonly loan: LoanConfig;
  readonly balances: readonly LoanBalance[];
  readonly payments: LoanYearPayments;
};

/** Why the figures are refused. It holds no value that was entered. */
export type LoanYearInputError = {
  readonly kind: "invalid-input";
  readonly field: "debt" | "interest";
};

/** One reason why the estimated interest of a loan can be wrong by more than the estimate itself. */
export type LoanYearGap =
  | { readonly kind: "not-covered"; readonly days: LoanDays | null; readonly needed: LoanDays }
  | { readonly kind: "missing"; readonly days: readonly IsoDate[] } // payment days without a payment
  | { readonly kind: "unclear"; readonly records: number } // > 0
  | { readonly kind: "undivided"; readonly amount: Money } // > 0
  | { readonly kind: "returned"; readonly amount: Money }; // > 0

/** The debt of one loan on 31 December. */
export type LoanYearDebt =
  | {
      readonly kind: "entered";
      readonly loanId: string;
      readonly balance: LoanBalance; // its `day` can be before 31 December
      readonly recordsAfter: number | null; // records after that day in the year; null when payments are unknown
    }
  | { readonly kind: "unknown"; readonly loanId: string; readonly reason: "no-balance" }
  | {
      readonly kind: "unknown";
      readonly loanId: string;
      readonly reason: "payment-after";
      readonly newest: LoanBalance; // the balance that does not count
    };

/** The interest that was paid on one loan in the year. */
export type LoanYearInterest =
  | {
      readonly kind: "estimated";
      readonly loanId: string;
      readonly interest: Money;
      readonly fee: Money; // the fees in the same payments; not in `interest`
      readonly gaps: readonly LoanYearGap[]; // empty: no known reason for doubt
      readonly rates: readonly ResolvedRate[]; // the rates behind the estimate, with their labels
    }
  | {
      readonly kind: "unknown";
      readonly loanId: string;
      readonly reason: "not-imported" | "not-readable";
    }
  | {
      readonly kind: "unknown";
      readonly loanId: string;
      readonly reason: "no-estimate";
      readonly gaps: readonly LoanYearGap[]; // at least one
    };

/** The app's amounts next to the figures. Every difference is app − tax return. */
export type LoanYearCheck = {
  readonly year: number;
  readonly amountsOf: "whole-loans"; // no share of a loan is known: a figure can be for only a part of it
  readonly debt: {
    readonly loans: readonly LoanYearDebt[];
    readonly total: Money | null;
    readonly figure: Money | null;
    readonly difference: Money | null;
  };
  readonly interest: {
    readonly loans: readonly LoanYearInterest[];
    readonly estimate: Money | null;
    readonly complete: boolean; // every loan is estimated, without a gap; still an estimate
    readonly figure: Money | null;
    readonly difference: Money | null;
  };
};
