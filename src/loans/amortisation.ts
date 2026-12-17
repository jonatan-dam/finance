// Loans Amortisation (src/loans/SPEC.md § Public API › Amortisation, T012, implemented in T017), and the
// rate-change schedule functions (§ Rate changes within a schedule, T035).
// Pure integer-øre schedules: interest is balance × annualRate ÷ 12 rounded once (core multiplyDivide).
// No floating point on money: products and ceilings that may pass 2^53 are done in bigint.
import {
  add,
  allocate,
  isMoney,
  min,
  multiplyDivide,
  ore,
  rateEquals,
  rateSign,
  subtract,
} from "../core/index.js";
import type { Money, MoneyResult, Rate, RoundingMode } from "../core/index.js";
import type {
  Amortisation,
  LoanConventions,
  LoanTerms,
  LoanTermsError,
  RateChange,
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
export function isNonNegativeRate(r: Rate): boolean {
  return rateSign(r) >= 0;
}

/** First invalid field of `amortisationSchedule`'s input (rows 1–8), or null. */
export function validateScheduleArgs(
  terms: LoanTerms,
  conventions: LoanConventions,
): string | null {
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
export function validatePaymentArgs(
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

/**
 * Rows the fixed-payment rule with payment `P` at `annualRate` needs to bring `balance` (> 0) to 0,
 * counted up to `cap` (T037 Plan rules, rule 5 keep-payment). Returns `cap` when the balance is not
 * cleared within `cap` rows, or when `P` does not exceed a row's interest.
 */
export function rowsToClear(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  rounding: RoundingMode,
  cap: number,
): number {
  let b = balance;
  for (let k = 1; k <= cap; k++) {
    const interest = monthlyInterest(b, annualRate, rounding);
    if (payment <= interest) return cap;
    b = subtract(b, min(subtract(payment, interest), b));
    if (b === 0) return k;
  }
  return cap;
}

// ---- Annuity and serial ----

/**
 * Smallest whole-øre payment that clears `principal` (> 0) within `termMonths` rows, by binary search
 * (the balance after k rows does not increase as the payment grows). Throws RangeError when no safe
 * payment clears it (X17).
 */
export function annuityPayment(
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

// ---- Rate changes within a schedule (SPEC § Rate changes within a schedule, T035) ----

/**
 * First invalid field of `changes` (SPEC Rate-change rules, Validation), or null. In list order,
 * `fromRow` before `annualRate`. `changes` not an array is a programmer error: TypeError (no values).
 * A change `annualRate` not built by core makes rateSign throw core's TypeError, which propagates.
 */
export function validateChanges(changes: readonly RateChange[]): string | null {
  if (!Array.isArray(changes)) throw new TypeError("rate changes must be an array");
  let previousFromRow = 1;
  for (let i = 0; i < changes.length; i++) {
    const change = changes[i] as RateChange;
    const fromRow: unknown = change.fromRow;
    if (
      typeof fromRow !== "number" ||
      !Number.isSafeInteger(fromRow) ||
      fromRow < 2 ||
      fromRow <= previousFromRow
    ) {
      return `changes[${String(i)}].fromRow`;
    }
    if (!isNonNegativeRate(change.annualRate)) return `changes[${String(i)}].annualRate`;
    previousFromRow = fromRow;
  }
  return null;
}

/**
 * The rate of row i for validated changes (increasing `fromRow`): the last change with `fromRow ≤ i`,
 * else the base rate. Rows must be asked for in increasing order.
 */
export function rateCursor(base: Rate, changes: readonly RateChange[]): (row: number) => Rate {
  let next = 0;
  let current = base;
  return (row: number): Rate => {
    for (let c = changes[next]; c !== undefined && c.fromRow <= row; c = changes[next]) {
      current = c.annualRate;
      next++;
    }
    return current;
  };
}

/** Fixed payment `P` with a rate per row (balance > 0, valid input): P never changes (SPEC Fixed payment). */
function fixedPaymentRowsWithChanges(
  balance: Money,
  rateOf: (row: number) => Rate,
  payment: Money,
  fee: Money,
  rounding: RoundingMode,
  maxRows: number,
): Schedule {
  const firstInterest = monthlyInterest(balance, rateOf(1), rounding);
  if (failsWithoutIterating(balance, firstInterest, payment, maxRows)) return PAYMENT_TOO_LOW;
  const rows: ScheduleRow[] = [];
  let b = balance;
  let interest = firstInterest;
  while (rows.length < maxRows) {
    if (payment <= interest) return PAYMENT_TOO_LOW;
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
    interest = monthlyInterest(b, rateOf(rows.length + 1), rounding);
  }
  return PAYMENT_TOO_LOW;
}

/** Serial rows with a rate per row: the parts of allocate(principal, termMonths) whatever the changes. */
function serialRowsWithChanges(
  principal: Money,
  rateOf: (row: number) => Rate,
  termMonths: number,
  fee: Money,
  rounding: RoundingMode,
): Schedule {
  const parts = allocate(principal, termMonths);
  const rows: ScheduleRow[] = [];
  let b = principal;
  for (const part of parts) {
    if (b === 0) break;
    const interest = monthlyInterest(b, rateOf(rows.length + 1), rounding);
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

/**
 * Annuity rows with term `n` and a rate per row (principal > 0): the payment is the T012 annuity payment
 * for (opening balance, rate, remaining rows) at row 1 and at each row whose rate is not rateEquals to
 * the previous row's; otherwise it is kept. Each payment clears its balance within the remaining rows at
 * its rate, so the rows end within `n` and P > I on every row (no payment-too-low path).
 */
function annuityRowsWithChanges(
  principal: Money,
  rateOf: (row: number) => Rate,
  termMonths: number,
  fee: Money,
  rounding: RoundingMode,
): Schedule {
  const rows: ScheduleRow[] = [];
  let b = principal;
  let previousRate = rateOf(1);
  let payment = annuityPayment(b, previousRate, rounding, termMonths);
  for (let i = 1; i <= termMonths; i++) {
    const rate = rateOf(i);
    if (i > 1 && !rateEquals(rate, previousRate)) {
      payment = annuityPayment(b, rate, rounding, termMonths - i + 1);
    }
    previousRate = rate;
    const interest = monthlyInterest(b, rate, rounding);
    const principalPart = min(subtract(payment, interest), b);
    const balanceAfter = subtract(b, principalPart);
    rows.push({
      index: i,
      payment: add(interest, principalPart),
      interest,
      principal: principalPart,
      fee,
      balanceAfter,
    });
    if (balanceAfter === 0) return { ok: true, value: rows };
    b = balanceAfter;
  }
  // Unreachable for valid input: the last payment clears its balance within the remaining rows.
  throw new RangeError(
    "amortisationScheduleWithRateChanges: the annuity did not end within its term",
  );
}

/** As `amortisationSchedule`, with the rate changing at the given rows: an annuity gets a new payment at each change, a serial loan keeps its principal parts. */
export function amortisationScheduleWithRateChanges(
  terms: LoanTerms,
  changes: readonly RateChange[],
  conventions: LoanConventions = DEFAULT_LOAN_CONVENTIONS,
): Schedule {
  const field = validateScheduleArgs(terms, conventions) ?? validateChanges(changes);
  if (field !== null) return invalid(field);
  const { principal, annualRate, termMonths, feePerPayment } = terms;
  if (principal === 0) return { ok: true, value: [] };
  const rounding = conventions.interestRounding;
  const rateOf = rateCursor(annualRate, changes);
  if (terms.amortisation === "serial") {
    return serialRowsWithChanges(principal, rateOf, termMonths, feePerPayment, rounding);
  }
  return annuityRowsWithChanges(principal, rateOf, termMonths, feePerPayment, rounding);
}

/** As `scheduleFromPayment`, with the rate changing at the given rows; every row but the last still pays `payment`. */
export function scheduleFromPaymentWithRateChanges(
  balance: Money,
  annualRate: Rate,
  payment: Money,
  feePerPayment: Money,
  changes: readonly RateChange[],
  conventions: LoanConventions = DEFAULT_LOAN_CONVENTIONS,
): Schedule {
  const field =
    validatePaymentArgs(balance, annualRate, payment, feePerPayment, conventions) ??
    validateChanges(changes);
  if (field !== null) return invalid(field);
  if (balance === 0) return { ok: true, value: [] };
  return fixedPaymentRowsWithChanges(
    balance,
    rateCursor(annualRate, changes),
    payment,
    feePerPayment,
    conventions.interestRounding,
    conventions.maxRows,
  );
}
