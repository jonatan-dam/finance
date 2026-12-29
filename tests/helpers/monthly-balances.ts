// Shared helpers for the tests of the monthly balances (src/loans/monthly-balances.*.test.ts, T143): the
// synthetic loans of src/loans/SPEC.md § Synthetic examples (Monthly balances), short builders for
// documents and balances, and the generators of criterion MB12. Every value is invented.
import * as fc from "fast-check";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IsoDate, LoanConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import type { FactIndex } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type { LoanBalance, LoanBalanceDocument } from "../../src/loans/index.js";
import { datedCaseArb } from "./dated-plan-cases.js";
import { LOAN_C as LOAN_C_NO_TOLERANCE } from "./dated-plan.js";
import { reachable } from "./json.js";
import { m, pct } from "./loans.js";
import { addDays, plannedPayment } from "./schedule-input.js";

// ---- Synthetic loans ----

/** Loan C of the T127 examples: serial, 12 %, 12 months from 2030-01-01, payment day 20, tolerance 5 000. */
export const LOAN_C: LoanConfig = { ...LOAN_C_NO_TOLERANCE, balance_tolerance_ore: m(5_000) };

/** Loan C31: Loan C with payment day 31. */
export const LOAN_C31: LoanConfig = { ...LOAN_C, payment_day: 31 };

// ---- Builders ----

/** A stored document of Loan C, written `day: balance` in the SPEC; null is a withdrawal. */
export function doc(day: IsoDate, balance: number | null): LoanBalanceDocument {
  return { version: 1, loanId: LOAN_C.id, day, balance: balance === null ? null : m(balance) };
}

/** A balance of `loan` (Loan C when absent), written `day: balance` in the SPEC. */
export function bal(day: IsoDate, balance: number, loan: LoanConfig = LOAN_C): LoanBalance {
  return { loanId: loan.id, day, balance: m(balance) };
}

/**
 * Freezes `value` and everything in it, and returns it. The other helpers with this function are not used
 * here: they load a file that sets another seed and fewer runs for fast-check.
 */
export function deepFreeze<T>(value: T): T {
  for (const part of reachable(value)) Object.freeze(part);
  return value;
}

/** `run` throws a TypeError, and its message holds none of `values`. */
export function expectTypeError(run: () => unknown, ...values: readonly string[]): void {
  let thrown: unknown = null;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(TypeError);
  const { message } = thrown as TypeError;
  for (const value of values) if (value !== "") expect(message).not.toContain(value);
}

// ---- Generators (MB12) ----

/** The largest generated balance, 10¹² øre. */
const MAX_BALANCE = 1_000_000_000_000;
/** The largest generated tolerance, 10⁹ øre. */
const MAX_TOLERANCE = 1_000_000_000;

/** A balance from 0 to 10¹² øre, with both ends and small amounts well represented. */
export const balanceArb: fc.Arbitrary<number> = fc.oneof(
  fc.constantFrom(0, 1, MAX_BALANCE),
  fc.integer({ min: 0, max: 10_000_000 }),
  fc.integer({ min: 0, max: MAX_BALANCE }),
);

const toleranceArb = fc.oneof(
  fc.constantFrom(0, 1, MAX_TOLERANCE),
  fc.integer({ min: 0, max: 100_000 }),
  fc.integer({ min: 0, max: MAX_TOLERANCE }),
);

/**
 * A day for a balance of `loan`: near `asOf`, some years after it, in December, or on, the day before or
 * the day after a payment day or the date of an extra.
 */
function balanceDayArb(loan: LoanConfig, asOf: IsoDate): fc.Arbitrary<IsoDate> {
  const shift = fc.integer({ min: -1, max: 1 });
  const extras = loan.extra_payments.map((e) => e.date);
  return fc.oneof(
    fc.integer({ min: 0, max: 60 }).map((n) => addDays(asOf, n)),
    fc.integer({ min: 0, max: 1500 }).map((n) => addDays(asOf, n)),
    fc.integer({ min: 0, max: 30 }).map((n) => addDays(`${asOf.slice(0, 4)}-12-01`, n)),
    fc
      .tuple(fc.integer({ min: 0, max: 24 }), shift)
      .map(([n, by]) => addDays(plannedPayment(asOf, loan.payment_day, n), by)),
    ...(extras.length === 0
      ? []
      : [fc.tuple(fc.constantFrom(...extras), shift).map(([d, by]) => addDays(d, by))]),
  );
}

/** One call of `compareLoanBalances`. */
export type BalancesCase = {
  readonly loan: LoanConfig;
  readonly balances: readonly LoanBalance[];
  readonly facts: FactIndex;
};

/**
 * The cases of MB12: the loans, series and dates of D18, with 1 to 6 balances on rising days and a
 * tolerance. Most lists hold a balance on the case's `asOf`, where the rate mostly resolves.
 */
export const balancesCaseArb: fc.Arbitrary<BalancesCase> = datedCaseArb.chain((c) => {
  const usual = Number.isSafeInteger(c.balance) && c.balance >= 0 ? c.balance : 0;
  const amount = fc.oneof(
    { weight: 2, arbitrary: fc.constant<number>(usual) },
    { weight: 3, arbitrary: balanceArb },
  );
  return fc
    .record({
      days: fc.uniqueArray(balanceDayArb(c.loan, c.asOf), { minLength: 1, maxLength: 6 }),
      withAsOf: fc.integer({ min: 0, max: 4 }).map((n) => n > 0),
      amounts: fc.array(amount, { minLength: 6, maxLength: 6 }),
      tolerance: toleranceArb,
    })
    .map(({ days, withAsOf, amounts, tolerance }) => {
      const all = withAsOf ? [...new Set([c.asOf, ...days])].slice(0, 6) : days;
      return {
        loan: { ...c.loan, balance_tolerance_ore: m(tolerance) },
        balances: all.sort().map((day, i) => bal(day, amounts[i] ?? 0, c.loan)),
        facts: c.facts,
      };
    });
});

/** MB12 cases of a loan in the `payment` form with rate 0 and no holidays; the first balance takes 2 to 60 payments. */
export const plainPaymentCaseArb: fc.Arbitrary<BalancesCase> = fc
  .tuple(balancesCaseArb, fc.integer({ min: 2, max: 60 }))
  .map(([c, n]) => ({
    ...c,
    loan: {
      ...c.loan,
      amortisation: "annuity",
      monthly_payment_ore: m(Math.floor((c.balances[0]?.balance ?? 0) / n) + 1),
      rate: { source: "config", value: pct("0") },
      payment_holidays: [],
      max_schedule_rows: 1200,
    },
  }));
