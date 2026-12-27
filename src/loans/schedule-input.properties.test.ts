// T033 loans: property tests of every invariant of scheduleInputFromConfig (src/loans/SPEC.md §
// Invariants › Schedule input from config; acceptance criterion M14). Ranges from M14: start_date and
// asOf in 2000–2060, payment_day 1–31, term_months 1–600, balance 0–10¹⁰ øre, rate 0–30 % in steps of
// 0.01 %, both kinds of loan, with and without monthly_payment_ore. Every value is synthetic.
// fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import { amortisationSchedule, scheduleFromPayment, scheduleInputFromConfig } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reachable } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bpArb,
  bpRate,
  feeArb,
  m,
  modeArb,
  pct,
  principalArb,
  termArb,
  unwrap,
} from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addDays,
  LOAN_S,
  paymentInput,
  plannedPayment,
  referenceRemaining,
  termInput,
} from "../../tests/helpers/schedule-input.js";

const TERM_ENDED = { ok: false, error: { kind: "term-ended" } } as const;

const FIRST_DAY = "2000-01-01";
const DAY_COUNT = 22_280; // 2000-01-01 + 22 280 days is 2060-12-31 (checked below)
const dateArb: fc.Arbitrary<IsoDate> = fc.oneof(
  fc.integer({ min: 0, max: DAY_COUNT }).map((n) => addDays(FIRST_DAY, n)),
  fc.constantFrom("2026-01-31", "2028-02-28", "2028-02-29", "2030-02-28", "2030-12-31"),
);
const paymentDayArb = fc.oneof(fc.integer({ min: 1, max: 31 }), fc.constantFrom(28, 29, 30, 31));

type TermLoan = LoanConfig & { readonly term_months: number; readonly start_date: IsoDate };

/** A loan that gives `term`: serial with or without monthly_payment_ore, or an annuity without it. */
const termLoanArb: fc.Arbitrary<TermLoan> = fc
  .record({
    form: fc.constantFrom("serial", "serial with payment", "annuity"),
    start_date: dateArb,
    payment_day: paymentDayArb,
    term_months: termArb,
    principal: fc.integer({ min: 1, max: 10_000_000_000 }),
    fee: feeArb,
    interest_rounding: modeArb,
    max_schedule_rows: fc.integer({ min: 1, max: 1200 }),
  })
  .map(({ form, principal, fee, ...rest }) => ({
    ...LOAN_S,
    ...rest,
    amortisation: form === "annuity" ? "annuity" : "serial",
    principal_ore: m(principal),
    fees_per_payment_ore: m(fee),
    ...(form === "serial with payment" ? { monthly_payment_ore: m(250_000) } : {}),
  }));

/** An annuity with monthly_payment_ore, with or without the term set: it gives `payment`. */
const paymentLoanArb: fc.Arbitrary<LoanConfig> = fc
  .tuple(termLoanArb, fc.integer({ min: 1, max: 1_000_000_000 }), fc.boolean())
  .map(([loan, payment, withTerm]) => {
    const { principal_ore, term_months, start_date, ...rest } = loan;
    return {
      ...rest,
      amortisation: "annuity",
      monthly_payment_ore: m(payment),
      ...(withTerm ? { principal_ore: principal_ore ?? m(1), term_months, start_date } : {}),
    };
  });
const loanArb = fc.oneof<fc.Arbitrary<LoanConfig>[]>(termLoanArb, paymentLoanArb);

/** A term loan and an asOf: any date, or one near the planned payments so that a part has passed. */
const termCaseArb = fc
  .record({ loan: termLoanArb, any: dateArb, part: fc.nat({ max: 1000 }), near: fc.boolean() })
  .map(({ loan, any, part, near }) => {
    const n = Math.floor((loan.term_months * part) / 1000);
    const planned = addDays(plannedPayment(loan.start_date, loan.payment_day, n), (part % 3) - 1);
    return { loan, asOf: near && planned <= "2060-12-31" ? planned : any };
  });
const positiveBalanceArb = principalArb.filter((b) => b > 0);

/** The months left according to the mapping, for balance 100 000; term-ended counts as 0. */
function monthsLeft(loan: LoanConfig, asOf: IsoDate): number {
  const result = scheduleInputFromConfig(loan, m(100_000), pct("12"), asOf);
  if (!result.ok && result.error.kind === "term-ended") return 0;
  return termInput(unwrap(result)).terms.termMonths;
}

describe("M14: the result is ok or term-ended, with the fields of the loan and the arguments", () => {
  it("term form: termMonths is the reference count, from 1 to term_months; term-ended only for a balance > 0", () => {
    expect(addDays(FIRST_DAY, DAY_COUNT)).toBe("2060-12-31");
    fc.assert(
      fc.property(termCaseArb, principalArb, bpArb, ({ loan, asOf }, balance, bp) => {
        const result = scheduleInputFromConfig(loan, m(balance), bpRate(bp), asOf);
        const remaining = referenceRemaining(
          loan.start_date,
          loan.payment_day,
          loan.term_months,
          asOf,
        );
        if (remaining === 0 && balance > 0) {
          expect(result).toEqual(TERM_ENDED);
          return;
        }
        const input = termInput(unwrap(result));
        expect(input).toEqual({
          kind: "term",
          terms: {
            principal: balance,
            annualRate: bpRate(bp),
            termMonths: Math.max(1, remaining),
            amortisation: loan.amortisation,
            feePerPayment: loan.fees_per_payment_ore,
          },
          conventions: {
            interestRounding: loan.interest_rounding,
            maxRows: loan.max_schedule_rows,
          },
        });
        expect(input.terms.termMonths).toBeGreaterThanOrEqual(1);
        expect(input.terms.termMonths).toBeLessThanOrEqual(loan.term_months);
      }),
    );
  });

  it("payment form: always ok, whatever the term set and asOf say", () => {
    fc.assert(
      fc.property(paymentLoanArb, dateArb, principalArb, bpArb, (loan, asOf, balance, bp) => {
        expect(scheduleInputFromConfig(loan, m(balance), bpRate(bp), asOf)).toEqual({
          ok: true,
          value: {
            kind: "payment",
            balance,
            annualRate: bpRate(bp),
            payment: loan.monthly_payment_ore,
            feePerPayment: loan.fees_per_payment_ore,
            conventions: {
              interestRounding: loan.interest_rounding,
              maxRows: loan.max_schedule_rows,
            },
          },
        });
      }),
    );
  });
});

describe("M14: how the remaining months change with asOf (balance > 0)", () => {
  it("a later asOf never gives more remaining months", () => {
    fc.assert(
      fc.property(termCaseArb, dateArb, ({ loan, asOf }, other) => {
        const [earlier, later] = asOf <= other ? [asOf, other] : [other, asOf];
        expect(monthsLeft(loan, later)).toBeLessThanOrEqual(monthsLeft(loan, earlier));
      }),
    );
  });

  it("from one payment day to the next: exactly one month less, until 0", () => {
    fc.assert(
      fc.property(termLoanArb, fc.nat({ max: 620 }), (loan, n) => {
        const here = plannedPayment(loan.start_date, loan.payment_day, n);
        const next = plannedPayment(loan.start_date, loan.payment_day, n + 1);
        const left = monthsLeft(loan, here);
        expect(left).toBe(Math.max(0, loan.term_months - n - 1));
        expect(monthsLeft(loan, next)).toBe(Math.max(0, left - 1));
      }),
    );
  });

  it("from a payment day up to the day before the next one nothing changes", () => {
    fc.assert(
      fc.property(
        termLoanArb,
        fc.nat({ max: 620 }),
        fc.nat({ max: 30 }),
        positiveBalanceArb,
        (loan, n, days, balance) => {
          const here = plannedPayment(loan.start_date, loan.payment_day, n);
          const dayBeforeNext = addDays(
            plannedPayment(loan.start_date, loan.payment_day, n + 1),
            -1,
          );
          const moved = addDays(here, days);
          const inside = moved < dayBeforeNext ? moved : dayBeforeNext;
          const at = (asOf: IsoDate) => scheduleInputFromConfig(loan, m(balance), pct("12"), asOf);
          const expected = at(here);
          expect(at(inside)).toEqual(expected);
          expect(at(dayBeforeNext)).toEqual(expected);
        },
      ),
    );
  });
});

describe("M14: what the result does not depend on", () => {
  it("principal_ore, rate, id, nickname, kind and detection have no effect", () => {
    const otherArb = fc.record({
      principal: fc.integer({ min: 1, max: 10_000_000_000 }),
      rate: fc.constantFrom<LoanConfig["rate"]>(
        { source: "config", value: pct("29.99") },
        { source: "fact", fact_prefix: "example.other_rate" },
      ),
      kind: fc.constantFrom<LoanConfig["kind"]>("student", "mortgage", "other"),
    });
    fc.assert(
      fc.property(loanArb, dateArb, principalArb, otherArb, (loan, asOf, balance, other) => {
        const changed: LoanConfig = {
          ...loan,
          principal_ore: m(other.principal),
          rate: other.rate,
          id: "loan-other",
          nickname: "another example",
          kind: other.kind,
          detection: { from_account: "acc-002", kid: "SYNTHETIC-KID" },
        };
        expect(scheduleInputFromConfig(changed, m(balance), pct("12"), asOf)).toEqual(
          scheduleInputFromConfig(loan, m(balance), pct("12"), asOf),
        );
      }),
    );
  });
});

describe("M14: the schedule functions accept the result", () => {
  it("term: amortisationSchedule gives ok when termMonths ≤ maxRows, else invalid-terms termMonths", () => {
    fc.assert(
      fc.property(termCaseArb, principalArb, bpArb, ({ loan, asOf }, balance, bp) => {
        const result = scheduleInputFromConfig(loan, m(balance), bpRate(bp), asOf);
        if (!result.ok) {
          expect(result).toEqual(TERM_ENDED);
          return;
        }
        const { terms, conventions } = termInput(result.value);
        const schedule = amortisationSchedule(terms, conventions);
        if (terms.termMonths <= conventions.maxRows) expect(schedule.ok).toBe(true);
        else
          expect(schedule).toEqual({
            ok: false,
            error: { kind: "invalid-terms", field: "termMonths" },
          });
      }),
    );
  });

  it("payment: scheduleFromPayment gives ok or payment-too-low, never invalid-terms", () => {
    fc.assert(
      fc.property(paymentLoanArb, dateArb, principalArb, bpArb, (loan, asOf, balance, bp) => {
        const p = paymentInput(unwrap(scheduleInputFromConfig(loan, m(balance), bpRate(bp), asOf)));
        const schedule = scheduleFromPayment(
          p.balance,
          p.annualRate,
          p.payment,
          p.feePerPayment,
          p.conventions,
        );
        if (!schedule.ok) expect(schedule.error).toEqual({ kind: "payment-too-low" });
      }),
    );
  });
});

describe("M14: pure and deterministic", () => {
  it("the same input gives the same result, and a deeply frozen loan is neither changed nor needed mutable", () => {
    fc.assert(
      fc.property(loanArb, dateArb, principalArb, (loan, asOf, balance) => {
        const before = structuredClone(loan);
        for (const part of reachable(loan)) Object.freeze(part);
        const rate = pct("12");
        const first = scheduleInputFromConfig(loan, m(balance), rate, asOf);
        expect(scheduleInputFromConfig(loan, m(balance), rate, asOf)).toEqual(first);
        expect(loan).toEqual(before);
        expect(rate).toEqual(pct("12"));
      }),
    );
  });
});
