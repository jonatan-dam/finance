// T040 loans: property tests of every invariant of the dated plan in the schedule from config
// (src/loans/SPEC.md § Invariants › Dated plan in the schedule from config; acceptance criterion D18).
// The cases are in tests/helpers/dated-plan-cases.ts: the loans, series and dates of K18 with 0–4 extras
// and 0–4 holidays that config accepts, under the four option pairs. The reference composition lists the
// rows' payment days one by one. Every value is synthetic. fast-check runs with the fixed seed of
// tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { Rate } from "../core/index.js";
import { allocate, rateEquals } from "../core/index.js";
import { allFacts } from "../facts/index.js";
import type { LoanSchedule, PlannedScheduleRow, RateStep, ScheduleRow } from "./index.js";
import { loanScheduleFromConfig, monthlyInterest, scheduleInputFromConfig } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  holidayKindOn,
  insideHoliday,
  paymentDaysOf,
  plannedExtraOn,
  referenceRemainingWithHolidays,
} from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type DatedCase,
  datedCaseArb,
  datedTermLoanArb,
  rollingCaseArb,
} from "../../tests/helpers/dated-plan-cases.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reachable } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, pct, unwrap } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { OPTION_PAIRS, planned } from "../../tests/helpers/planned.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  composeReference,
  composeT035Reference,
  emptyIndex,
} from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays, plannedPayment, remainingMonths } from "../../tests/helpers/schedule-input.js";

const run = (c: DatedCase, loan: LoanConfig = c.loan) =>
  loanScheduleFromConfig(loan, c.balance, c.asOf, c.facts);

/** The rows as planned rows, read as ScheduleRow first so that the cast is valid for either row type (D14). */
function rowsOf(value: LoanSchedule): readonly PlannedScheduleRow[] {
  const built: readonly ScheduleRow[] = value.rows;
  return built as readonly PlannedScheduleRow[];
}

/** The rate of row k from rateSteps: the step with the largest fromRow ≤ k. */
function rateOfRow(steps: readonly RateStep[], k: number): Rate {
  let rate: Rate | undefined;
  for (const s of steps) if (s.fromRow <= k) rate = s.rate.annualRate;
  if (rate === undefined) throw new Error(`no step covers row ${String(k)}`);
  return rate;
}

const at = (r: ScheduleRow) => `row ${String(r.index)}`;

/** Checks `check` on every ok result of the generated cases. */
function forEveryOk(check: (value: LoanSchedule, c: DatedCase) => void): void {
  fc.assert(
    fc.property(datedCaseArb, (c) => {
      const result = run(c);
      if (result.ok) check(result.value, c);
    }),
    { numRuns: 500 },
  );
}

// Measured locally on 2026-12-21: slowest loans property test 2.9 s in a full run; limit is at least 4 times that.
const PROPERTY_TIMEOUT_MS = 15_000;

describe("D18: the generated cases cover the plan", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("among 200 cases, at least 10 have an ok schedule with each of: an extra, a principal holiday, a full holiday, a rate change", () => {
    const schedules = fc.sample(datedCaseArb, 200).flatMap((c) => {
      const result = run(c);
      return result.ok ? [result.value] : [];
    });
    const count = (test: (value: LoanSchedule) => boolean) => schedules.filter(test).length;
    const counts = {
      extra: count((v) => rowsOf(v).some((r) => r.extra > 0)),
      principal: count((v) => rowsOf(v).some((r) => r.holiday === "principal")),
      full: count((v) => rowsOf(v).some((r) => r.holiday === "full")),
      rateChange: count((v) => v.rateSteps.length > 1),
    };
    for (const [what, n] of Object.entries(counts)) expect(n, what).toBeGreaterThanOrEqual(10);
  });
});

describe("D18: composition", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("the result equals the reference composition (steps 1–7, payment days one by one); a failure is its first failure", () => {
    fc.assert(
      fc.property(datedCaseArb, (c) => {
        expect(run(c)).toEqual(composeReference(c.loan, c.balance, c.asOf, c.facts));
      }),
      { numRuns: 1000 },
    );
  });

  it("no invalid-terms field starts with changes, extras or holidays, and none is afterExtra or afterHoliday", () => {
    fc.assert(
      fc.property(datedCaseArb, (c) => {
        const result = run(c);
        if (!result.ok && result.error.kind === "invalid-terms")
          expect(result.error.field).not.toMatch(
            /^(changes|extras|holidays|afterExtra|afterHoliday)/,
          );
      }),
    );
  });
});

describe("D18: every T037 row invariant holds for rows", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("index, amounts, interest at the rate of the covering rateSteps step, and the balance chain to 0", () => {
    forEveryOk((value, c) => {
      const { input, rateSteps } = value;
      const rows = rowsOf(value);
      const fee = input.kind === "term" ? input.terms.feePerPayment : input.feePerPayment;
      let opening: number = c.balance;
      let repaid = 0;
      rows.forEach((r, i) => {
        for (const amount of [r.payment, r.interest, r.principal, r.fee, r.balanceAfter, r.extra])
          expectValidMoney(amount);
        expectValidMoney(r.capitalised);
        expect(r.index).toBe(i + 1);
        expect(r.payment, at(r)).toBe(r.interest + r.principal);
        expect(r.fee, at(r)).toBe(fee);
        expect(r.interest + r.capitalised, `${at(r)} accrued interest`).toBe(
          monthlyInterest(
            m(opening),
            rateOfRow(rateSteps, r.index),
            input.conventions.interestRounding,
          ),
        );
        expect(r.balanceAfter, `${at(r)} balance chain`).toBe(
          opening - r.principal - r.extra + r.capitalised,
        );
        if (i < rows.length - 1) expect(r.balanceAfter, at(r)).toBeGreaterThan(0);
        else expect(r.balanceAfter, `${at(r)}, the last`).toBe(0);
        opening = r.balanceAfter;
        repaid += r.principal + r.extra - r.capitalised;
      });
      expect(repaid, "principal + extra − capitalised over all rows").toBe(c.balance);
    });
  });

  it("a regular row repays principal; a principal holiday repays none; a full holiday pays nothing but the fee", () => {
    forEveryOk((value) => {
      for (const r of rowsOf(value)) {
        if (r.holiday === null) expect(r.principal, at(r)).toBeGreaterThan(0);
        else expect(r.principal, at(r)).toBe(0);
        if (r.holiday === "full") expect([r.interest, r.payment], at(r)).toEqual([0, 0]);
        else expect(r.capitalised, at(r)).toBe(0);
      }
    });
  });

  it("the row counts stay within maxRows and the term, lengthened only by holiday rows under extend", () => {
    forEveryOk((value, c) => {
      const { input } = value;
      const rows = rowsOf(value);
      expect(rows.length).toBeLessThanOrEqual(input.conventions.maxRows);
      if (input.kind === "payment") return;
      const { termMonths } = input.terms;
      const holidayRows = rows.filter((r) => r.holiday !== null).length;
      expect(rows.length - holidayRows, "regular rows").toBeLessThanOrEqual(termMonths);
      if (c.loan.after_payment_holiday === "extend") return;
      // Under keep-end, when no holiday covers row termMonths or later, the loan ends by row termMonths.
      const lastTermDay = paymentDaysOf(c.loan, input, c.asOf, termMonths)[
        termMonths - 1
      ] as IsoDate;
      if (c.loan.payment_holidays.every((h) => h.to < lastTermDay))
        expect(rows.length).toBeLessThanOrEqual(termMonths);
    });
  });

  it("fixed payment: every regular row but the last regular row of the schedule pays the payment; the last pays at most it", () => {
    forEveryOk(({ input, ...value }) => {
      if (input.kind !== "payment") return;
      const rows = rowsOf({ input, ...value });
      for (const r of rows.filter((x) => x.holiday === null)) {
        if (r.index < rows.length) expect(r.payment, at(r)).toBe(input.payment);
        else expect(r.payment, at(r)).toBeLessThanOrEqual(input.payment);
      }
    });
  });

  it("annuity with a term: between two recomputes, every regular row but the schedule's last has the same payment", () => {
    forEveryOk((value, c) => {
      const { input, rateSteps } = value;
      if (input.kind !== "term" || input.terms.amortisation !== "annuity") return;
      const rows = rowsOf(value);
      let plan: { readonly payment: number; readonly rate: Rate } | null = null;
      for (const r of rows) {
        const rate = rateOfRow(rateSteps, r.index);
        if (r.holiday === null) {
          if (plan === null || !rateEquals(plan.rate, rate)) plan = { payment: r.payment, rate };
          else if (r.index < rows.length) expect(r.payment, at(r)).toBe(plan.payment);
          else expect(r.payment, `${at(r)}, the last`).toBeLessThanOrEqual(plan.payment);
        }
        // Rules 3 and 5: the next regular row gets a new payment.
        if (
          r.holiday === "full" ||
          (r.holiday !== null && c.loan.after_payment_holiday === "keep-end") ||
          (r.extra > 0 && c.loan.after_extra_payment === "keep-term")
        )
          plan = null;
      }
    });
  });

  it("serial: without extras and full holidays under extend, the regular rows' principal parts are allocate(balance, termMonths) in order", () => {
    fc.assert(
      fc.property(datedCaseArb, (c) => {
        const result = run(c, {
          ...c.loan,
          extra_payments: [],
          payment_holidays: c.loan.payment_holidays.filter((h) => h.kind === "principal"),
          after_payment_holiday: "extend",
        });
        if (!result.ok || result.value.input.kind !== "term") return;
        const { terms } = result.value.input;
        if (terms.amortisation !== "serial") return;
        const parts = rowsOf(result.value)
          .filter((r) => r.holiday === null)
          .map((r) => r.principal);
        expect(parts).toEqual(
          allocate(terms.principal, terms.termMonths).filter((part) => part > 0),
        );
      }),
    );
  });
});

describe("D18: dated entries on rows", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("a row has a holiday exactly when its payment day is inside a configured holiday, with that entry's kind", () => {
    forEveryOk((value, c) => {
      const rows = rowsOf(value);
      const days = paymentDaysOf(c.loan, value.input, c.asOf, rows.length);
      expect(rows.map((r) => r.holiday)).toEqual(days.map((d) => holidayKindOn(c.loan, d)));
    });
  });

  it("a row has an extra only when some extra goes with it: the planned sum, or less only when the row ends at 0", () => {
    forEveryOk((value, c) => {
      const rows = rowsOf(value);
      const days = paymentDaysOf(c.loan, value.input, c.asOf, rows.length);
      for (const r of rows) {
        const amount = plannedExtraOn(c.loan, days, c.asOf, r.index);
        if (r.balanceAfter > 0) expect(r.extra, at(r)).toBe(amount);
        else expect(r.extra, at(r)).toBeLessThanOrEqual(amount);
      }
    });
  });
});

describe("D18: entries that can be removed without a change", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("every extra dated on or before asOf", () => {
    fc.assert(
      fc.property(datedCaseArb, (c) => {
        const extra_payments = c.loan.extra_payments.filter((e) => e.date > c.asOf);
        expect(run(c, { ...c.loan, extra_payments })).toEqual(run(c));
      }),
    );
  });

  /** True when one of the loan's planned payment days falls in the holiday's range. */
  function hasPaymentDay(loan: LoanConfig, from: IsoDate, to: IsoDate): boolean {
    const isPayment = loan.amortisation === "annuity" && loan.monthly_payment_ore !== undefined;
    const start = isPayment ? from : (loan.start_date ?? from);
    return plannedPayment(start > from ? start : from, loan.payment_day, 0) <= to;
  }

  it("every holiday without a payment day in its range", () => {
    fc.assert(
      fc.property(datedCaseArb, (c) => {
        const payment_holidays = c.loan.payment_holidays.filter((h) =>
          hasPaymentDay(c.loan, h.from, h.to),
        );
        expect(run(c, { ...c.loan, payment_holidays })).toEqual(run(c));
      }),
    );
  });

  it("under keep-end, and for the payment form, every holiday that ended on or before asOf", () => {
    fc.assert(
      fc.property(datedCaseArb, (c) => {
        const isPayment =
          c.loan.amortisation === "annuity" && c.loan.monthly_payment_ore !== undefined;
        const loan: LoanConfig = isPayment
          ? c.loan
          : { ...c.loan, after_payment_holiday: "keep-end" };
        const payment_holidays = loan.payment_holidays.filter((h) => h.to > c.asOf);
        expect(run(c, { ...loan, payment_holidays })).toEqual(run(c, loan));
      }),
    );
  });

  it("without dated entries, the T035 result with rows planned (0, 0 and null), whatever the two options are", () => {
    fc.assert(
      fc.property(datedCaseArb, (c) => {
        const bare: LoanConfig = { ...c.loan, extra_payments: [], payment_holidays: [] };
        const before = composeT035Reference(bare, c.balance, c.asOf, c.facts);
        const expected = before.ok
          ? { ok: true, value: { ...before.value, rows: before.value.rows.map(planned) } }
          : before;
        for (const [after_extra_payment, after_payment_holiday] of OPTION_PAIRS)
          expect(run(c, { ...bare, after_extra_payment, after_payment_holiday })).toEqual(expected);
      }),
    );
  });
});

describe("D18: remaining months of the term form (scheduleInputFromConfig, balance > 0)", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  /** The remaining months, with "term-ended" as 0. */
  const months = (loan: LoanConfig, asOf: IsoDate): number => {
    const remaining = remainingMonths(loan, asOf);
    return remaining === "term-ended" ? 0 : remaining;
  };

  it("term_months less the payment days passed, those inside a holiday not counted under extend; from 1 to term_months, or term-ended", () => {
    fc.assert(
      fc.property(datedTermLoanArb, ({ loan, asOf }) => {
        const expected = referenceRemainingWithHolidays(loan, asOf);
        expect(remainingMonths(loan, asOf)).toBe(expected === 0 ? "term-ended" : expected);
        expect(expected).toBeLessThanOrEqual(loan.term_months ?? 0);
      }),
    );
  });

  it("a later asOf never gives more remaining months", () => {
    fc.assert(
      fc.property(datedTermLoanArb, fc.nat({ max: 1500 }), ({ loan, asOf }, days) => {
        expect(months(loan, addDays(asOf, days))).toBeLessThanOrEqual(months(loan, asOf));
      }),
    );
  });

  it("from one payment day to the next: one month less until 0, or the same number when the next is inside a holiday under extend", () => {
    fc.assert(
      fc.property(datedTermLoanArb, ({ loan }) => {
        const term = loan.term_months ?? 0;
        const payDay = (n: number) => plannedPayment(loan.start_date ?? "", loan.payment_day, n);
        let previous = months(loan, payDay(0));
        // At most 4 holidays of 8 months (9 payment days) can lengthen the term.
        for (let n = 1; n <= term + 36 && previous > 0; n += 1) {
          const day = payDay(n);
          const free = loan.after_payment_holiday === "extend" && insideHoliday(loan, day);
          const now = months(loan, day);
          expect(now, day).toBe(free ? previous : previous - 1);
          previous = now;
        }
        expect(previous, "the term ends").toBe(0);
      }),
    );
  });

  it("extra_payments and after_extra_payment never affect the mapping", () => {
    fc.assert(
      fc.property(datedCaseArb, (c) => {
        const map = (loan: LoanConfig) =>
          scheduleInputFromConfig(loan, c.balance, pct("12"), c.asOf);
        const result = map(c.loan);
        for (const after_extra_payment of ["keep-term", "keep-payment"] as const)
          expect(map({ ...c.loan, extra_payments: [], after_extra_payment })).toEqual(result);
      }),
    );
  });
});

describe("D18: rolling forward (serial, config rate, keep-term and extend)", {
  timeout: PROPERTY_TIMEOUT_MS,
}, () => {
  it("the schedule from row k's balanceAfter, as of row k's payment day, has exactly the rows after row k, indexed from 1", () => {
    let compared = 0;
    fc.assert(
      fc.property(rollingCaseArb, fc.nat(), ({ loan, balance, asOf }, pick) => {
        const result = unwrap(loanScheduleFromConfig(loan, balance, asOf, emptyIndex()));
        const rows = rowsOf(result);
        if (rows.length < 2) return;
        const days = paymentDaysOf(loan, result.input, asOf, rows.length);
        // Any row except the last, and every row with an entry or just before one.
        const ks = new Set([1 + (pick % (rows.length - 1))]);
        for (const r of rows)
          if (r.extra > 0 || r.holiday !== null) ks.add(r.index - 1).add(r.index);
        for (const k of ks) {
          const row = rows[k - 1];
          const day = days[k - 1];
          if (row === undefined || day === undefined || k === rows.length) continue;
          const rolled = unwrap(loanScheduleFromConfig(loan, row.balanceAfter, day, emptyIndex()));
          expect(rolled.rows, `from row ${String(k)}`).toEqual(
            rows.slice(k).map((r) => ({ ...r, index: r.index - k })),
          );
          compared += 1;
        }
      }),
    );
    expect(compared, "rows compared").toBeGreaterThan(200);
  });
});

describe("D18: nothing thrown, pure and deterministic", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("the same input gives the same result; a deeply frozen loan and the facts index are not changed; nothing is thrown", () => {
    fc.assert(
      fc.property(datedCaseArb, (c) => {
        const loanBefore = structuredClone(c.loan);
        const factsBefore = structuredClone(allFacts(c.facts));
        for (const part of reachable(c.loan)) Object.freeze(part);
        const first = run(c);
        expect(run(c)).toEqual(first);
        expect(c.loan).toEqual(loanBefore);
        expect(allFacts(c.facts)).toEqual(factsBefore);
      }),
    );
  });
});
