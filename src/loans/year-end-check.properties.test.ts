// T165 loans: property tests of every T153 invariant of checkLoanYear (src/loans/SPEC.md § Invariants › Year-end
// check; the second half of acceptance criterion YC12). The cases are in
// tests/helpers/year-end-check-cases.ts, with frozen arguments. Each property counts the cases that it is
// about. Every value is synthetic. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { rateSign } from "../core/index.js";
import type { LoanYearCheck, LoanYearFigures, LoanYearInput } from "./index.js";
import {
  checkLoanYear,
  missingLoanPayments,
  resolveLoanRate,
  totalLoanPayments,
  yearEndLoanBalance,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, unwrap } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays } from "../../tests/helpers/schedule-input.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  estimatedIn,
  isPlannedDay,
  paymentsIn,
  referenceGaps,
  withBalances,
  type YearCase,
  yearCaseArb,
  yearDays,
  yearOf,
} from "../../tests/helpers/year-end-check-cases.js";

const PROPERTY_TIMEOUT_MS = 60_000;
const NO_FIGURES: LoanYearFigures = { debt: null, interest: null };
const GAP_KINDS = ["not-covered", "missing", "unclear", "undivided", "returned"];

const run = (c: YearCase, changes: Partial<YearCase> = {}): LoanYearCheck => {
  const { year, loans, figures, facts } = { ...c, ...changes };
  return unwrap(checkLoanYear(year, loans, figures, facts));
};

/** The element of `list` at `i`; both lists of a check have one element per loan. */
function at<T>(list: readonly T[], i: number): T {
  const element = list[i];
  if (element === undefined) throw new Error("the list has no element for this loan");
  return element;
}

/** Counts by name, and the check that each of `names` was seen at least `least` times. */
function counter() {
  const counts = new Map<string, number>();
  return {
    seen: (what: string) => counts.set(what, (counts.get(what) ?? 0) + 1),
    expectAll: (names: readonly string[], least: number) => {
      for (const name of names) expect(counts.get(name) ?? 0, name).toBeGreaterThanOrEqual(least);
    },
  };
}

/** Runs `check` on the generated cases: 200, unless a kind is so rare that it needs more. */
function forEveryCase(check: (c: YearCase, result: LoanYearCheck) => void, numRuns = 200): void {
  fc.assert(
    fc.property(yearCaseArb, (c) => {
      check(c, run(c));
    }),
    { numRuns },
  );
}

/** Runs `check` on every loan of the generated cases, with its place in the lists of the result. */
function forEveryLoan(
  check: (input: LoanYearInput, i: number, result: LoanYearCheck, c: YearCase) => void,
  numRuns = 200,
): void {
  forEveryCase((c, result) => {
    c.loans.forEach((input, i) => {
      check(input, i, result, c);
    });
  }, numRuns);
}

describe("YC12: the generated cases cover the kinds", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("among 1000 cases, at least 10 of each kind of debt, interest and gap, 1 to 3 loans, and years on all sides", () => {
    const { seen, expectAll } = counter();
    for (const c of fc.sample(yearCaseArb, 1000)) {
      const { debt, interest } = run(c);
      seen(`${String(c.loans.length)} loans`);
      for (const d of debt.loans) seen(d.kind === "entered" ? "entered" : d.reason);
      for (const x of interest.loans) {
        seen(x.kind === "estimated" ? "estimated" : x.reason);
        if ("gaps" in x) for (const gap of x.gaps) seen(gap.kind);
      }
      if (interest.complete) seen("complete");
      const years = c.loans.flatMap((input) => paymentsIn(input).map(({ day }) => yearOf(day)));
      if (years.length > 0) {
        if (c.year < Math.min(...years)) seen("year before");
        if (years.includes(c.year)) seen("year in");
        if (c.year > Math.max(...years)) seen("year after");
      }
      for (const figure of [c.figures.debt, c.figures.interest])
        seen(figure === null ? "figure null" : figure === 0 ? "figure 0" : "figure");
    }
    const kinds = [
      ...["1 loans", "2 loans", "3 loans", "entered", "no-balance", "payment-after"],
      ...["estimated", "not-imported", "not-readable", "no-estimate", "complete", ...GAP_KINDS],
      ...["year before", "year in", "year after", "figure null", "figure 0", "figure"],
    ];
    expectAll(kinds, 10);
  });
});

describe("YC12: the group", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("both lists have one element per loan, in the order of loans; year and amountsOf are always there", () => {
    let several = 0;
    forEveryCase((c, result) => {
      const ids = c.loans.map(({ loan }) => loan.id);
      expect(result.debt.loans.map((x) => x.loanId)).toEqual(ids);
      expect(result.interest.loans.map((x) => x.loanId)).toEqual(ids);
      expect([result.year, result.amountsOf]).toEqual([c.year, "whole-loans"]);
      if (ids.length > 1) several += 1;
    });
    expect(several).toBeGreaterThan(50);
  });

  it("another order of loans gives the same elements in that order, and the same sums and differences", () => {
    let moved = 0;
    const shuffled = yearCaseArb.chain((c) =>
      fc.record({
        c: fc.constant(c),
        order: fc.shuffledSubarray([...c.loans.keys()], { minLength: c.loans.length }),
      }),
    );
    fc.assert(
      fc.property(shuffled, ({ c, order }) => {
        const result = run(c);
        const other = run(c, { loans: order.map((i) => at(c.loans, i)) });
        expect(other).toStrictEqual({
          ...result,
          debt: { ...result.debt, loans: order.map((i) => at(result.debt.loans, i)) },
          interest: { ...result.interest, loans: order.map((i) => at(result.interest.loans, i)) },
        });
        if (order.some((i, place) => i !== place)) moved += 1;
      }),
    );
    expect(moved).toBeGreaterThan(50);
  });

  it("a sum is null exactly when an amount is unknown, and else the sum of the loans", () => {
    const { seen, expectAll } = counter();
    forEveryCase((_, { debt, interest }) => {
      const balances = debt.loans.map((x) => (x.kind === "entered" ? x.balance.balance : null));
      const parts = interest.loans.map((x) => (x.kind === "estimated" ? x.interest : null));
      for (const [name, sum, amounts] of [
        ["total", debt.total, balances],
        ["estimate", interest.estimate, parts],
      ] as const) {
        const known = amounts.filter((a) => a !== null);
        const all = known.length === amounts.length;
        expect(sum).toBe(all ? known.reduce<number>((a, b) => a + b, 0) : null);
        if (sum !== null) expectValidMoney(sum);
        seen(`${name} ${all ? "known" : "null"}`);
        if (all && known.length > 1) seen(`${name} of several`);
      }
    });
    const names = ["total", "estimate"].flatMap((n) => [`${n} known`, `${n} null`]);
    expectAll([...names, "total of several", "estimate of several"], 5);
  });

  it("a difference is null exactly when its sum or its figure is null, and else sum − figure", () => {
    const { seen, expectAll } = counter();
    forEveryCase((c, { debt, interest }) => {
      expect([debt.figure, interest.figure]).toEqual([c.figures.debt, c.figures.interest]);
      for (const [name, sum, { figure, difference }] of [
        ["debt", debt.total, debt],
        ["interest", interest.estimate, interest],
      ] as const) {
        const expected = sum === null || figure === null ? null : sum - figure;
        expect(difference).toBe(expected);
        if (difference !== null) expectValidMoney(difference);
        seen(`${name} ${expected === null ? "null" : "difference"}`);
      }
    });
    expectAll(["debt null", "debt difference", "interest null", "interest difference"], 10);
  });

  it("the figures change nothing but figure and difference", () => {
    let withFigures = 0;
    forEveryCase((c, result) => {
      const none = run(c, { figures: NO_FIGURES });
      const { debt, interest } = result;
      expect(result).toStrictEqual({
        ...none,
        debt: { ...none.debt, figure: debt.figure, difference: debt.difference },
        interest: {
          ...none.interest,
          figure: interest.figure,
          difference: interest.difference,
        },
      });
      if (debt.difference !== null || interest.difference !== null) withFigures += 1;
    });
    expect(withFigures).toBeGreaterThan(20);
  });

  it("complete is true exactly when no loan is unknown and no loan has a gap", () => {
    const { seen, expectAll } = counter();
    forEveryCase((_, { interest }) => {
      const complete = interest.loans.every((x) => x.kind === "estimated" && x.gaps.length === 0);
      expect(interest.complete).toBe(complete);
      seen(String(complete));
    });
    expectAll(["true", "false"], 5);
  });
});

describe("YC12: the debt", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("an entered balance is what yearEndLoanBalance gives; else the reason tells whether there is a balance", () => {
    const { seen, expectAll } = counter();
    forEveryLoan(({ loan, balances, payments }, i, { debt }, { year }) => {
      const element = at(debt.loans, i);
      const { to } = yearDays(year);
      const balance = yearEndLoanBalance(loan, balances, year);
      const newest = balances.findLast((b) => b.day <= to);
      expect(element.kind === "entered").toBe(balance !== null);
      if (element.kind === "entered") {
        expect(element.balance).toStrictEqual(balance);
        expect(element.recordsAfter === null).toBe(payments.kind === "unknown");
        seen("entered");
      } else if (element.reason === "payment-after") {
        expect(element.newest).toStrictEqual(newest);
        seen(element.reason);
      } else {
        expect(newest).toBeUndefined();
        seen(element.reason);
      }
    });
    expectAll(["entered", "payment-after", "no-balance"], 20);
  });

  it("a balance dated after the year changes nothing in the result", () => {
    let removed = 0;
    let added = 0;
    fc.assert(
      fc.property(yearCaseArb, fc.integer({ min: 1, max: 400 }), (c, by) => {
        const result = run(c);
        const { to } = yearDays(c.year);
        const until = c.loans.map((input) => {
          const kept = input.balances.filter((b) => b.day <= to);
          removed += input.balances.length - kept.length;
          return withBalances(input, kept, c.facts);
        });
        expect(run(c, { loans: until })).toStrictEqual(result);
        const later = until.map((input) => {
          const day = addDays(to, by);
          added += 1;
          const extra = { loanId: input.loan.id, day, balance: m(0) };
          return withBalances(input, [...input.balances, extra], c.facts);
        });
        expect(run(c, { loans: later })).toStrictEqual(result);
      }),
    );
    expect(removed).toBeGreaterThan(20);
    expect(added).toBeGreaterThan(200);
  });
});

describe("YC12: the interest", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("interest and fee are those of totalLoanPayments for the year; without an estimated payment 0, and only without a gap", () => {
    const { seen, expectAll } = counter();
    forEveryLoan(({ loan, payments }, i, { interest }, { year }) => {
      const element = at(interest.loans, i);
      if (payments.kind === "unknown") {
        expect(element).toStrictEqual({
          kind: "unknown",
          loanId: loan.id,
          reason: payments.reason,
        });
        return;
      }
      const { divisions, unclear } = payments;
      const totals = totalLoanPayments(loan, divisions, unclear, yearDays(year));
      const none = estimatedIn(loan, divisions, year).length === 0;
      if (element.kind === "unknown") {
        expect([element.reason, none]).toEqual(["no-estimate", true]);
        expect("gaps" in element && element.gaps.length > 0).toBe(true);
        seen("no-estimate");
        return;
      }
      expect([element.interest, element.fee]).toEqual([totals.interest, totals.fee]);
      if (none) expect([element.interest, element.gaps, element.rates]).toEqual([0, [], []]);
      seen(none ? "0 without a payment" : "estimated");
      if (element.interest > 0) seen("interest");
      if (element.fee > 0) seen("fee");
    });
    expectAll(["no-estimate", "0 without a payment", "estimated", "interest", "fee"], 10);
  });

  it("the estimates of all years add up to the total of the whole time", () => {
    let several = 0;
    const check = (c: YearCase) => {
      for (const input of c.loans) {
        const { loan, payments } = input;
        if (payments.kind === "unknown") continue;
        const { divisions, unclear } = payments;
        const years = divisions.map((d) => yearOf(d.payment.day));
        const [first, last] = [Math.min(...years), Math.max(...years)];
        const estimates: number[] = [];
        for (let year = first; year <= last; year += 1) {
          const element = at(run(c, { year, loans: [input] }).interest.loans, 0);
          if (element.kind === "estimated") estimates.push(element.interest);
        }
        if (years.length === 0 || estimates.length !== last - first + 1) continue;
        const whole = { from: yearDays(first).from, to: yearDays(last).to };
        const { interest } = totalLoanPayments(loan, divisions, unclear, whole);
        expect(estimates.reduce((a, b) => a + b, 0)).toBe(interest);
        if (estimates.filter((n) => n > 0).length > 1) several += 1;
      }
    };
    fc.assert(fc.property(yearCaseArb, check), { numRuns: 500 });
    expect(several).toBeGreaterThanOrEqual(10);
  });

  it("the gaps are those of the table: each kind at most once, in its order, with their days and amounts", () => {
    const { seen, expectAll } = counter();
    forEveryLoan((input, i, { interest }, { year }) => {
      const element = at(interest.loans, i);
      if (!("gaps" in element)) return;
      const places = element.gaps.map(({ kind }) => GAP_KINDS.indexOf(kind));
      expect(places).toEqual([...new Set(places)].sort((a, b) => a - b));
      expect(element.gaps).toStrictEqual(referenceGaps(input, year));
      for (const { kind } of element.gaps) seen(kind);
      if (element.gaps.length > 1) seen("several");
      if (element.gaps.length === 0) seen("none");
    });
    expectAll([...GAP_KINDS, "several", "none"], 10);
  });

  it("every day of a missing gap is a planned payment day without a payment, up to 31 December", () => {
    const { seen, expectAll } = counter();
    forEveryLoan(({ loan, balances, payments }, i, { interest }, { year }) => {
      const element = at(interest.loans, i);
      if (!("gaps" in element) || payments.kind === "unknown" || payments.days === null) return;
      const paid = payments.divisions.map((d) => d.payment);
      const all = missingLoanPayments(loan, balances, paid, payments.days);
      for (const gap of element.gaps) {
        if (gap.kind !== "missing") continue;
        for (const day of gap.days) {
          expect(isPlannedDay(loan, day)).toBe(true);
          expect(day <= yearDays(year).to).toBe(true);
          expect(all).toContain(day);
          expect(paid.some((p) => p.kind === "payment" && p.dueDay === day)).toBe(false);
          seen(day < yearDays(year).from ? "before the year" : "in the year");
        }
      }
    }, 1000);
    expectAll(["before the year", "in the year"], 10);
  });

  it("needed holds 1 January of the year, and longer days never add a not-covered gap", () => {
    const { seen, expectAll } = counter();
    const longerArb = fc.tuple(yearCaseArb, fc.nat({ max: 800 }), fc.nat({ max: 800 }));
    fc.assert(
      fc.property(longerArb, ([c, before, after]) => {
        const notCovered = (loans: readonly LoanYearInput[]) =>
          run(c, { loans }).interest.loans.map((x) =>
            "gaps" in x ? x.gaps.find((gap) => gap.kind === "not-covered") : undefined,
          );
        const longer = c.loans.map((input): LoanYearInput => {
          const { payments } = input;
          if (payments.kind === "unknown" || payments.days === null) return input;
          const { from, to } = payments.days;
          const days = { from: addDays(from, -before), to: addDays(to, after) };
          return { ...input, payments: { ...payments, days } };
        });
        const now = notCovered(longer);
        notCovered(c.loans).forEach((gap, i) => {
          if (gap === undefined) {
            expect(now[i]).toBeUndefined();
            seen("covered");
            return;
          }
          const january = yearDays(c.year).from;
          expect(gap.needed.from <= january && january <= gap.needed.to).toBe(true);
          seen(now[i] === undefined ? "covered by the longer days" : "still not covered");
        });
      }),
    );
    expectAll(["covered", "covered by the longer days", "still not covered"], 5);
  });

  it("the rates are there exactly when a payment is estimated: each once, not below 0, as resolveLoanRate gives it", () => {
    const { seen, expectAll } = counter();
    forEveryLoan(({ loan, payments }, i, { interest }, { year, facts }) => {
      const element = at(interest.loans, i);
      if (element.kind !== "estimated" || payments.kind === "unknown") return;
      const { rates } = element;
      const estimates = estimatedIn(loan, payments.divisions, year);
      if (loan.rate.source === "config") {
        const own = { source: "config", annualRate: loan.rate.value };
        expect(rates).toStrictEqual(estimates.length === 0 ? [] : [own]);
        if (estimates.length > 0) seen("config");
        return;
      }
      const ids = rates.map((r) => (r.source === "fact" ? r.factId : ""));
      expect(new Set(ids).size).toBe(ids.length);
      if (estimates.length === 0) expect(rates).toEqual([]);
      // Interest above 0 needs a rate.
      if (element.interest > 0) expect(rates.length).toBeGreaterThan(0);
      for (const rate of rates) expect(rateSign(rate.annualRate)).toBeGreaterThanOrEqual(0);
      // Every rate is that of a day from a month before the first balance to the end of the year: a late
      // payment after a balance has a due day before it.
      const [first] = estimates.map((d) => d.from.day).sort();
      if (first === undefined) return;
      const found = new Map<string, unknown>();
      for (let day = addDays(first, -31); day <= yearDays(year).to; day = addDays(day, 1)) {
        const rate = resolveLoanRate(loan.rate, day, facts);
        if (rate.ok && rate.value.source === "fact") found.set(rate.value.factId, rate.value);
      }
      for (const [k, id] of ids.entries()) expect(rates[k]).toStrictEqual(found.get(id));
      if (rates.length > 0) seen("fact");
      if (rates.length > 1) seen("several facts");
    }, 1000);
    expectAll(["config", "fact", "several facts"], 5);
  });
});

describe("YC12: pure and deterministic", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("a second call with the same frozen arguments gives the same result, and the arguments stay as they are", () => {
    let estimates = 0;
    forEveryCase((c, result) => {
      const before = structuredClone({ loans: c.loans, figures: c.figures });
      expect(run(c)).toStrictEqual(result);
      // A structured clone has no Rate, so it is compared by toEqual, which skips the class.
      expect({ loans: c.loans, figures: c.figures }).toEqual(before);
      if (result.interest.estimate !== null) estimates += 1;
    });
    expect(estimates).toBeGreaterThan(20);
  });
});
