// Loans Amortisation (src/loans/SPEC.md § Public API › Amortisation, T012, implemented in T017).
// Pure integer-øre schedules: interest is balance × annualRate ÷ 12 rounded once (core multiplyDivide).
// No floating point on money: products and ceilings that may pass 2^53 are done in bigint.
import {
  add,
  allocate,
  isMoney,
  min,
  multiplyDivide,
  ore,
  rateSign,
  subtract,
} from "../core/index.js";
import type { Money, MoneyResult, Rate, RoundingMode } from "../core/index.js";
import type {
  Amortisation,
  LoanConventions,
  LoanTerms,
  LoanTermsError,
  ScheduleRow,
} from "./types.js";

/** Months per year: every month is one twelfth of a year (SPEC: "the 12 is months per year, not a rate"). */
const MONTHS_PER_YEAR = 12;

/** Default row cap (SPEC convention default, not a public rate, limit or tax fact). */
const DEFAULT_MAX_ROWS = 1200;

/** Conventions used when a caller passes none: `{ interestRounding: "half-away-from-zero", maxRows: 1200 }`. */
export const DEFAULT_LOAN_CONVENTIONS: LoanConventions = Object.freeze({
  interestRounding: "half-away-from-zero",
  maxRows: DEFAULT_MAX_ROWS,
});

/** The five core rounding modes; the Record type makes the type checker require all of them. */
const ROUNDING_MODES: Readonly<Record<RoundingMode, true>> = {
  "half-away-from-zero": true,
  "half-even": true,
  floor: true,
  ceil: true,
  "toward-zero": true,
};

const AMORTISATION_KINDS: Readonly<Record<Amortisation, true>> = { annuity: true, serial: true };

type Schedule = MoneyResult<readonly ScheduleRow[], LoanTermsError>;

const PAYMENT_TOO_LOW: Schedule = { ok: false, error: { kind: "payment-too-low" } };

function invalid(field: string): Schedule {
  return { ok: false, error: { kind: "invalid-terms", field } };
}

/** One month's interest on an opening balance: balance × annualRate ÷ 12, rounded once with `rounding`. */
export function monthlyInterest(balance: Money, annualRate: Rate, rounding: RoundingMode): Money {
  return multiplyDivide(balance, annualRate, MONTHS_PER_YEAR, rounding);
}

// ---- Validation (SPEC Rules › Validation table, first failure wins) ----

function isNonNegativeMoney(x: unknown): x is Money {
  return isMoney(x) && x >= 0;
}

function isCount(x: unknown): x is number {
  return typeof x === "number" && Number.isSafeInteger(x) && x >= 1;
}

function isRoundingMode(x: unknown): x is RoundingMode {
  return typeof x === "string" && Object.hasOwn(ROUNDING_MODES, x);
}

function isAmortisation(x: unknown): x is Amortisation {
  return typeof x === "string" && Object.hasOwn(AMORTISATION_KINDS, x);
}

/** A Rate ≥ 0. rateSign throws core's TypeError for a Rate not built by core; loans lets it propagate (A18). */
function isNonNegativeRate(r: Rate): boolean {
  return rateSign(r) >= 0;
}

/** First invalid field of `amortisationSchedule`'s input (rows 1–8), or null. */
function validateScheduleArgs(terms: LoanTerms, conventions: LoanConventions): string | null {
  if (!isNonNegativeMoney(terms.principal)) return "principal";
  if (!isNonNegativeRate(terms.annualRate)) return "annualRate";
  if (!isCount(terms.termMonths)) return "termMonths";
  if (!isAmortisation(terms.amortisation)) return "amortisation";
  if (!isNonNegativeMoney(terms.feePerPayment)) return "feePerPayment";
  if (!isRoundingMode(conventions.interestRounding)) return "conventions.interestRounding";
  if (!isCount(conventions.maxRows)) return "conventions.maxRows";
  if (terms.termMonths > conventions.maxRows) return "termMonths";
  return null;
}

/** First invalid field of `scheduleFromPayment`'s input (rows 1–6), or null. */
function validatePaymentArgs(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  feePerPayment: Money,
  conventions: LoanConventions,
): string | null {
  if (!isNonNegativeMoney(balance)) return "balance";
  if (!isNonNegativeRate(annualRate)) return "annualRate";
  if (!isMoney(payment) || payment <= 0) return "payment";
  if (!isNonNegativeMoney(feePerPayment)) return "feePerPayment";
  if (!isRoundingMode(conventions.interestRounding)) return "conventions.interestRounding";
  if (!isCount(conventions.maxRows)) return "conventions.maxRows";
  return null;
}

// ---- Fixed payment (SPEC Rules › Fixed payment, Early row bound) ----

/**
 * True if a fixed payment can never bring `balance` (> 0) to 0 within `maxRows` rows, decided without
 * iterating: the payment does not exceed row 1's interest (A7), or ceil(balance ÷ payment) > maxRows (A17).
 */
function failsWithoutIterating(
  balance: Money,
  firstInterest: Money,
  payment: Money,
  maxRows: number,
): boolean {
  if (payment <= firstInterest) return true;
  // ceil(b ÷ P) > maxRows  ⇔  b > maxRows × P (exact, in bigint).
  return BigInt(balance) > BigInt(maxRows) * BigInt(payment);
}

/** Rows for a fixed payment `P` (balance > 0, valid input): principal min(P − I, b) until the balance is 0. */
function fixedPaymentRows(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  fee: Money,
  rounding: RoundingMode,
  maxRows: number,
): Schedule {
  const firstInterest = monthlyInterest(balance, annualRate, rounding);
  if (failsWithoutIterating(balance, firstInterest, payment, maxRows)) return PAYMENT_TOO_LOW;
  const rows: ScheduleRow[] = [];
  let b = balance;
  let interest = firstInterest;
  while (rows.length < maxRows) {
    const principal = min(subtract(payment, interest), b);
    const balanceAfter = subtract(b, principal);
    rows.push({
      index: rows.length + 1,
      payment: add(interest, principal),
      interest,
      principal,
      fee,
      balanceAfter,
    });
    if (balanceAfter === 0) return { ok: true, value: rows };
    b = balanceAfter;
    interest = monthlyInterest(b, annualRate, rounding);
  }
  return PAYMENT_TOO_LOW;
}

/**
 * Balance-only probe of the same rule as fixedPaymentRows: true if payment `P` brings the balance to 0
 * within `maxRows` rows. Stops early once the remaining balance exceeds remaining rows × P (each row's
 * principal is at most P), which does not change the answer.
 */
function clearsWithin(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  rounding: RoundingMode,
  maxRows: number,
): boolean {
  let b = balance;
  let interest = monthlyInterest(b, annualRate, rounding);
  if (failsWithoutIterating(b, interest, payment, maxRows)) return false;
  for (let rowsLeft = maxRows; rowsLeft > 0; rowsLeft--) {
    // A product above 2^53 rounds to a float ≥ 2^53 > b, so the comparison stays exact for safe b.
    if (b > rowsLeft * payment) return false;
    if (payment <= interest) return false;
    b = subtract(b, min(subtract(payment, interest), b));
    if (b === 0) return true;
    interest = monthlyInterest(b, annualRate, rounding);
  }
  return false;
}

// ---- Annuity and serial ----

/**
 * Smallest whole-øre payment that clears `principal` (> 0) within `termMonths` rows, by binary search
 * (the balance after k rows does not increase as the payment grows). Throws RangeError when no safe
 * payment clears it (X17).
 */
function annuityPayment(
  principal: Money,
  annualRate: Rate,
  rounding: RoundingMode,
  termMonths: number,
): Money {
  const firstInterest = monthlyInterest(principal, annualRate, rounding);
  // principal + first interest clears in one row; capped at the safe range without overflowing.
  const capped = firstInterest > Number.MAX_SAFE_INTEGER - principal;
  let hi = capped ? ore(Number.MAX_SAFE_INTEGER) : add(principal, firstInterest);
  if (!clearsWithin(principal, annualRate, hi, rounding, termMonths)) {
    throw new RangeError(
      "amortisationSchedule: the annuity payment is outside the safe-integer range",
    );
  }
  const n = BigInt(termMonths);
  const atLeastShare = ore(Number((BigInt(principal) + n - 1n) / n)); // ceil(principal ÷ termMonths)
  let lo = add(firstInterest, ore(1)) > atLeastShare ? add(firstInterest, ore(1)) : atLeastShare;
  while (lo < hi) {
    const mid = ore(Number((BigInt(lo) + BigInt(hi)) / 2n));
    if (clearsWithin(principal, annualRate, mid, rounding, termMonths)) hi = mid;
    else lo = add(mid, ore(1));
  }
  return hi;
}

/** Serial rows: principal parts allocate(principal, termMonths), stopping once the balance is 0. */
function serialRows(
  principal: Money,
  annualRate: Rate,
  termMonths: number,
  fee: Money,
  rounding: RoundingMode,
): Schedule {
  const parts = allocate(principal, termMonths);
  const rows: ScheduleRow[] = [];
  let b = principal;
  for (const part of parts) {
    if (b === 0) break;
    const interest = monthlyInterest(b, annualRate, rounding);
    const balanceAfter = subtract(b, part);
    rows.push({
      index: rows.length + 1,
      payment: add(interest, part),
      interest,
      principal: part,
      fee,
      balanceAfter,
    });
    b = balanceAfter;
  }
  return { ok: true, value: rows };
}

// ---- Public functions ----

/** Payment schedule until the balance is 0 (at most `termMonths` rows). */
export function amortisationSchedule(
  terms: LoanTerms,
  conventions: LoanConventions = DEFAULT_LOAN_CONVENTIONS,
): Schedule {
  const field = validateScheduleArgs(terms, conventions);
  if (field !== null) return invalid(field);
  const { principal, annualRate, termMonths, feePerPayment } = terms;
  if (principal === 0) return { ok: true, value: [] };
  const rounding = conventions.interestRounding;
  if (terms.amortisation === "serial") {
    return serialRows(principal, annualRate, termMonths, feePerPayment, rounding);
  }
  const payment = annuityPayment(principal, annualRate, rounding, termMonths);
  // termMonths ≤ maxRows, so this equals scheduleFromPayment(principal, annualRate, payment, …) (A4).
  return fixedPaymentRows(principal, annualRate, payment, feePerPayment, rounding, termMonths);
}

/** Annuity schedule for a fixed payment (interest + principal) until the balance is 0; the last payment may be smaller. */
export function scheduleFromPayment(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  feePerPayment: Money,
  conventions: LoanConventions = DEFAULT_LOAN_CONVENTIONS,
): Schedule {
  const field = validatePaymentArgs(balance, annualRate, payment, feePerPayment, conventions);
  if (field !== null) return invalid(field);
  if (balance === 0) return { ok: true, value: [] };
  return fixedPaymentRows(
    balance,
    annualRate,
    payment,
    feePerPayment,
    conventions.interestRounding,
    conventions.maxRows,
  );
}
