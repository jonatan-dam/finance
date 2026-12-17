// Loans: extra payments and payment holidays (src/loans/SPEC.md § Extra payments and payment holidays,
// T037). Two schedule functions take a plan: T035's rate changes, extra principal payments and payment
// holidays, each by row number. Pure integer-øre rows with core add/subtract/min; interest is
// monthlyInterest (core multiplyDivide, rounded once). Products that may pass 2^53 are done in bigint.
import { add, allocate, isMoney, min, rateEquals, subtract, ZERO } from "../core/index.js";
import type { Money, MoneyResult, Rate, RoundingMode } from "../core/index.js";
import {
  annuityPayment,
  DEFAULT_LOAN_CONVENTIONS,
  monthlyInterest,
  rateCursor,
  rowsToClear,
  validateChanges,
  validatePaymentArgs,
  validateScheduleArgs,
} from "./amortisation.js";
import type {
  AfterExtra,
  AfterHoliday,
  ExtraPayment,
  HolidayKind,
  LoanConventions,
  LoanTerms,
  LoanTermsError,
  PaymentHoliday,
  PlannedScheduleRow,
  SchedulePlan,
} from "./types.js";

type Planned = MoneyResult<readonly PlannedScheduleRow[], LoanTermsError>;

const PAYMENT_TOO_LOW: Planned = { ok: false, error: { kind: "payment-too-low" } };

function invalid(field: string): Planned {
  return { ok: false, error: { kind: "invalid-terms", field } };
}

/** The allowed values; the Record types make the type checker require all of them. */
const HOLIDAY_KINDS: Readonly<Record<HolidayKind, true>> = { principal: true, full: true };
const AFTER_EXTRA: Readonly<Record<AfterExtra, true>> = { "keep-term": true, "keep-payment": true };
const AFTER_HOLIDAY: Readonly<Record<AfterHoliday, true>> = { extend: true, "keep-end": true };

/** The empty plan, frozen: `{ changes: [], extras: [], holidays: [], afterExtra: "keep-term", afterHoliday: "extend" }`. */
export const DEFAULT_SCHEDULE_PLAN: SchedulePlan = Object.freeze({
  changes: Object.freeze([]),
  extras: Object.freeze([]),
  holidays: Object.freeze([]),
  afterExtra: "keep-term",
  afterHoliday: "extend",
});

// ---- Validation (SPEC Plan rules › Validation and Thrown errors) ----

function isRow(x: unknown): x is number {
  return typeof x === "number" && Number.isSafeInteger(x) && x >= 1;
}

function isOneOf(table: Readonly<Record<string, true>>, x: unknown): boolean {
  return typeof x === "string" && Object.hasOwn(table, x);
}

/**
 * First invalid field of the plan, or null: `changes` as in T035, then each extra, then each holiday,
 * then `afterExtra`, then `afterHoliday`. A plan that is not an object, or a list that is not an array,
 * is a programmer error: TypeError (no values in the message).
 */
function validatePlan(plan: SchedulePlan): string | null {
  const shape: unknown = plan;
  if (typeof shape !== "object" || shape === null) throw new TypeError("plan must be an object");
  if (
    !Array.isArray(plan.changes) ||
    !Array.isArray(plan.extras) ||
    !Array.isArray(plan.holidays)
  ) {
    throw new TypeError("plan changes, extras and holidays must be arrays");
  }
  const changes = validateChanges(plan.changes);
  if (changes !== null) return changes;
  let previousRow = 0;
  for (let i = 0; i < plan.extras.length; i++) {
    const extra = plan.extras[i] as ExtraPayment;
    const row: unknown = extra.row;
    if (!isRow(row) || row <= previousRow) return `extras[${String(i)}].row`;
    const amount: unknown = extra.amount;
    if (!isMoney(amount) || amount <= 0) return `extras[${String(i)}].amount`;
    previousRow = row;
  }
  let previousToRow = 0;
  for (let i = 0; i < plan.holidays.length; i++) {
    const holiday = plan.holidays[i] as PaymentHoliday;
    const fromRow: unknown = holiday.fromRow;
    if (!isRow(fromRow) || fromRow <= previousToRow) return `holidays[${String(i)}].fromRow`;
    const toRow: unknown = holiday.toRow;
    if (!isRow(toRow) || toRow < fromRow) return `holidays[${String(i)}].toRow`;
    if (!isOneOf(HOLIDAY_KINDS, holiday.kind)) return `holidays[${String(i)}].kind`;
    previousToRow = toRow;
  }
  if (!isOneOf(AFTER_EXTRA, plan.afterExtra)) return "afterExtra";
  if (!isOneOf(AFTER_HOLIDAY, plan.afterHoliday)) return "afterHoliday";
  return null;
}

// ---- Cursors (rows asked for in increasing order; work grows with the list length only) ----

/** The holiday that covers row i, or undefined for a regular row. */
function holidayCursor(
  holidays: readonly PaymentHoliday[],
): (row: number) => PaymentHoliday | undefined {
  let next = 0;
  return (row: number): PaymentHoliday | undefined => {
    for (let h = holidays[next]; h !== undefined && h.toRow < row; h = holidays[next]) next++;
    const h = holidays[next];
    return h !== undefined && h.fromRow <= row ? h : undefined;
  };
}

/** The amount of the extra planned for row i, or 0. */
function extraCursor(extras: readonly ExtraPayment[]): (row: number) => Money {
  let next = 0;
  return (row: number): Money => {
    for (let e = extras[next]; e !== undefined && e.row < row; e = extras[next]) next++;
    const e = extras[next];
    return e !== undefined && e.row === row ? e.amount : ZERO;
  };
}

/**
 * True when the result is decided at row i without building more rows: a `principal` holiday covers
 * row i through row `maxRows` and no extra is planned from row i on, so the balance stays above 0
 * through row `maxRows` (Bounded work).
 */
function staysUntilCap(
  holiday: PaymentHoliday | undefined,
  extras: readonly ExtraPayment[],
  row: number,
  maxRows: number,
): boolean {
  if (holiday?.kind !== "principal" || holiday.toRow < maxRows) return false;
  const last = extras[extras.length - 1];
  return last === undefined || last.row < row;
}

// ---- Rows (SPEC Plan rules, row table) ----

/** One planned row from its opening balance `b`, accrued interest and regular principal (0 on holiday rows). */
function plannedRow(
  index: number,
  b: Money,
  accrued: Money,
  kind: HolidayKind | null,
  regularPrincipal: Money,
  plannedExtra: Money,
  fee: Money,
): PlannedScheduleRow {
  const interest = kind === "full" ? ZERO : accrued;
  const capitalised = kind === "full" ? accrued : ZERO;
  const principal = kind === null ? regularPrincipal : ZERO;
  const rest = add(subtract(b, principal), capitalised);
  const extra = min(plannedExtra, rest);
  return {
    index,
    payment: add(interest, principal),
    interest,
    principal,
    fee,
    balanceAfter: subtract(rest, extra),
    extra,
    capitalised,
    holiday: kind,
  };
}

/** Fixed payment `P` (balance > 0, valid input): P never changes; holiday rows are not checked against P. */
function fixedPaymentPlannedRows(
  balance: Money,
  rateOf: (row: number) => Rate,
  payment: Money,
  fee: Money,
  rounding: RoundingMode,
  maxRows: number,
  plan: SchedulePlan,
): Planned {
  // T017 early bound: regular rows repay at most P, holiday rows nothing, so ceil(b ÷ P) > maxRows fails.
  if (plan.extras.length === 0 && BigInt(balance) > BigInt(maxRows) * BigInt(payment)) {
    return PAYMENT_TOO_LOW;
  }
  const holidayOf = holidayCursor(plan.holidays);
  const extraOf = extraCursor(plan.extras);
  const rows: PlannedScheduleRow[] = [];
  let b = balance;
  for (let i = 1; i <= maxRows; i++) {
    const holiday = holidayOf(i);
    if (staysUntilCap(holiday, plan.extras, i, maxRows)) return PAYMENT_TOO_LOW;
    const accrued = monthlyInterest(b, rateOf(i), rounding);
    const kind = holiday?.kind ?? null;
    let principal = ZERO;
    if (kind === null) {
      if (payment <= accrued) return PAYMENT_TOO_LOW;
      principal = min(subtract(payment, accrued), b);
    }
    const row = plannedRow(i, b, accrued, kind, principal, extraOf(i), fee);
    rows.push(row);
    if (row.balanceAfter === 0) return { ok: true, value: rows };
    b = row.balanceAfter;
  }
  return PAYMENT_TOO_LOW;
}

/** Smallest k ≤ cap such that the k unused parts from `from` sum to at least `balance`, else cap. */
function partsNeeded(balance: Money, parts: readonly Money[], from: number, cap: number): number {
  let total = ZERO;
  for (let k = 1; k <= cap; k++) {
    total = add(total, parts[from + k - 1] ?? ZERO);
    if (total >= balance) return k;
  }
  return cap;
}

/**
 * Loan with a term (principal > 0, valid input): rules 1–6 of SPEC Plan rules › Loan with a term.
 * `left` is the rows of the term left; the repayment plan is the annuity payment and its rate, or the
 * serial parts. Recomputes at the first regular row, after the flag is set, and at a rate change.
 */
function termPlannedRows(
  terms: LoanTerms,
  rateOf: (row: number) => Rate,
  plan: SchedulePlan,
  rounding: RoundingMode,
  maxRows: number,
): Planned {
  const annuity = terms.amortisation === "annuity";
  const keepEnd = plan.afterHoliday === "keep-end";
  const holidayOf = holidayCursor(plan.holidays);
  const extraOf = extraCursor(plan.extras);
  const rows: PlannedScheduleRow[] = [];
  let b = terms.principal;
  let left = terms.termMonths;
  let flag = false;
  let hasPlan = false;
  let payment = ZERO;
  let planRate = terms.annualRate;
  let parts: Money[] = [];
  let nextPart = 0;
  for (let i = 1; i <= maxRows; i++) {
    const holiday = holidayOf(i);
    if (staysUntilCap(holiday, plan.extras, i, maxRows)) return invalid("termMonths");
    const rate = rateOf(i);
    const accrued = monthlyInterest(b, rate, rounding);
    const kind = holiday?.kind ?? null;
    let principal = ZERO;
    if (kind === null) {
      // Rule 1: recompute the repayment plan.
      if (!hasPlan || flag || (annuity && !rateEquals(rate, planRate))) {
        left = Math.max(left, 1);
        if (annuity) {
          payment = annuityPayment(b, rate, rounding, left);
          planRate = rate;
        } else {
          parts = allocate(b, left);
          nextPart = 0;
        }
        hasPlan = true;
        flag = false;
      }
      // Rule 2.
      principal = annuity ? min(subtract(payment, accrued), b) : min(parts[nextPart++] ?? ZERO, b);
      if (principal <= 0) {
        // Unreachable for valid input: a recomputed plan clears its balance within `left` rows.
        throw new RangeError("plannedAmortisationSchedule: a regular row repays nothing");
      }
    } else if (kind === "full" || keepEnd) {
      // Rule 3.
      flag = true;
    }
    const row = plannedRow(i, b, accrued, kind, principal, extraOf(i), terms.feePerPayment);
    // Rule 4.
    if (kind === null || keepEnd) left = Math.max(left - 1, 0);
    // Rule 5.
    if (row.extra > 0 && row.balanceAfter > 0) {
      if (plan.afterExtra === "keep-term") flag = true;
      else if (hasPlan) {
        const count = annuity
          ? rowsToClear(row.balanceAfter, planRate, payment, rounding, left)
          : partsNeeded(row.balanceAfter, parts, nextPart, left);
        left = Math.min(left, count);
      }
    }
    rows.push(row);
    if (row.balanceAfter === 0) return { ok: true, value: rows };
    b = row.balanceAfter;
  }
  // Rule 6: row maxRows was built and the balance is above 0.
  return invalid("termMonths");
}

// ---- Public functions ----

/** As `amortisationScheduleWithRateChanges`, with the plan's extras and holidays applied. */
export function plannedAmortisationSchedule(
  terms: LoanTerms,
  plan: SchedulePlan,
  conventions: LoanConventions = DEFAULT_LOAN_CONVENTIONS,
): Planned {
  const field = validateScheduleArgs(terms, conventions) ?? validatePlan(plan);
  if (field !== null) return invalid(field);
  if (terms.principal === 0) return { ok: true, value: [] };
  return termPlannedRows(
    terms,
    rateCursor(terms.annualRate, plan.changes),
    plan,
    conventions.interestRounding,
    conventions.maxRows,
  );
}

/** As `scheduleFromPaymentWithRateChanges`, with the plan's extras and holidays; the payment never changes. */
export function plannedScheduleFromPayment(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  feePerPayment: Money,
  plan: SchedulePlan,
  conventions: LoanConventions = DEFAULT_LOAN_CONVENTIONS,
): Planned {
  const field =
    validatePaymentArgs(balance, annualRate, payment, feePerPayment, conventions) ??
    validatePlan(plan);
  if (field !== null) return invalid(field);
  if (balance === 0) return { ok: true, value: [] };
  return fixedPaymentPlannedRows(
    balance,
    rateCursor(annualRate, plan.changes),
    payment,
    feePerPayment,
    conventions.interestRounding,
    conventions.maxRows,
    plan,
  );
}
