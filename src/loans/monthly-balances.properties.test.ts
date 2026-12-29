// T143 loans: property tests of every invariant of the monthly balances (src/loans/SPEC.md § Invariants ›
// Monthly balances; the second half of acceptance criterion MB12). The cases are in
// tests/helpers/monthly-balances.ts: the loans, series and dates of D18 with 1 to 6 balances from 0 to 10¹²
// øre and tolerances from 0 to 10⁹ øre. Each property counts the cases that it is about. Every value is
// synthetic. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import { allFacts } from "../facts/index.js";
import type { LoanBalance, LoanBalanceComparison, LoanBalanceDocument } from "./index.js";
import {
  compareLoanBalances,
  createLoanBalance,
  latestLoanBalance,
  loanScheduleFromConfig,
  readLoanBalances,
  yearEndLoanBalance,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { extra, withDated } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, unwrap } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  balanceArb,
  type BalancesCase,
  balancesCaseArb,
  deepFreeze,
  doc,
  LOAN_C,
  plainPaymentCaseArb,
} from "../../tests/helpers/monthly-balances.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { rowPaymentDay } from "../../tests/helpers/rate-changes.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays, plannedPayment } from "../../tests/helpers/schedule-input.js";

const PROPERTY_TIMEOUT_MS = 30_000;

type Compared = Extract<LoanBalanceComparison, { kind: "compared" }>;

const compare = (c: BalancesCase, balances: readonly LoanBalance[] = c.balances) =>
  compareLoanBalances(c.loan, balances, c.facts);

const comparedOf = (list: readonly LoanBalanceComparison[]): Compared[] =>
  list.filter((x) => x.kind === "compared");

/** The comparison of `b` with `from` alone. */
function comparePair(c: BalancesCase, from: LoanBalance, b: LoanBalance): LoanBalanceComparison {
  const second = compare(c, [from, b])[1];
  if (second === undefined) throw new Error("two balances give two elements");
  return second;
}

/** Runs `check` on every `compared` element of the generated cases, and returns how many there were. */
function forEveryCompared(
  cases: fc.Arbitrary<BalancesCase>,
  check: (x: Compared, c: BalancesCase) => void,
): number {
  let count = 0;
  fc.assert(
    fc.property(cases, (c) => {
      for (const x of comparedOf(compare(c))) {
        check(x, c);
        count += 1;
      }
    }),
  );
  return count;
}

/** The dates of the loan's extras after `from` and up to `to`, with their sum. */
function extrasBetween(loan: LoanConfig, from: IsoDate, to: IsoDate) {
  const entries = loan.extra_payments.filter((e) => e.date > from && e.date <= to);
  return { count: entries.length, sum: entries.reduce((s, e) => s + e.amount_ore, 0) };
}

describe("MB12: the generated cases cover the kinds", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("among 1000 cases, at least 10 elements of each kind, with and without rows, extras and holidays, in both loan forms", () => {
    const elements = fc
      .sample(balancesCaseArb, 1000)
      .flatMap((c) => compare(c).map((x) => ({ x, loan: c.loan })));
    const count = (test: (x: LoanBalanceComparison, loan: LoanConfig) => boolean) =>
      elements.filter(({ x, loan }) => test(x, loan)).length;
    const withRows = (x: LoanBalanceComparison): x is Compared =>
      x.kind === "compared" && x.rows > 0;
    const counts = {
      first: count((x) => x.kind === "first"),
      noForecast: count((x) => x.kind === "no-forecast"),
      noRows: count((x) => x.kind === "compared" && x.rows === 0 && x.from.balance > 0),
      fromZero: count((x) => x.kind === "compared" && x.from.balance === 0),
      rows: count(withRows),
      extras: count(
        (x, loan) =>
          x.kind === "compared" &&
          x.from.balance > 0 &&
          extrasBetween(loan, x.from.day, x.balance.day).count > 0,
      ),
      holidays: count(
        (x, loan) =>
          withRows(x) &&
          loan.payment_holidays.some((h) => h.from > x.from.day && h.from <= x.balance.day),
      ),
      steps: count((x) => withRows(x) && x.rateSteps.length > 1),
      serial: count((x, loan) => withRows(x) && loan.amortisation === "serial"),
      annuity: count((x, loan) => withRows(x) && loan.amortisation === "annuity"),
    };
    for (const [what, n] of Object.entries(counts)) expect(n, what).toBeGreaterThanOrEqual(10);
  });
});

describe("MB12: documents", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  /** A few days, so that a list often holds more than one document for a day. */
  const dayArb = fc.integer({ min: 0, max: 9 }).map((n) => addDays("2030-02-24", n));
  const documentArb = fc
    .tuple(dayArb, fc.oneof(balanceArb, fc.constant(null)))
    .map(([day, balance]) => doc(day, balance));
  const documentsArb = fc.array(documentArb, { maxLength: 20 });
  const read = (documents: readonly unknown[]) => unwrap(readLoanBalances(LOAN_C, documents));

  it("every document from createLoanBalance is accepted by readLoanBalances for the same loan, also after JSON", () => {
    let [balances, withdrawals] = [0, 0];
    fc.assert(
      fc.property(
        balancesCaseArb,
        fc.nat({ max: 400 }),
        fc.option(balanceArb),
        ({ loan, balances: list }, later, entered) => {
          const day = list[0]?.day ?? "";
          const balance = entered === null ? null : m(entered);
          const document = unwrap(createLoanBalance(loan, day, balance, addDays(day, later)));
          const expected = {
            ok: true,
            value: balance === null ? [] : [{ loanId: loan.id, day, balance }],
          };
          expect(readLoanBalances(loan, [document])).toStrictEqual(expected);
          const stored: unknown = JSON.parse(JSON.stringify(document));
          expect(readLoanBalances(loan, [stored])).toStrictEqual(expected);
          if (balance === null) withdrawals += 1;
          else balances += 1;
        },
      ),
    );
    expect(balances).toBeGreaterThan(20);
    expect(withdrawals).toBeGreaterThan(20);
  });

  it("at most one balance per day, with days that rise strictly: the last document of each day, unless it is null", () => {
    let repeated = 0;
    fc.assert(
      fc.property(documentsArb, (documents) => {
        const result = read(documents);
        result.forEach((b, i) => {
          expect(b.day > (result[i - 1]?.day ?? "")).toBe(true);
        });
        const days = [...new Set(documents.map((d) => d.day))].sort();
        const last = days.map((day) => documents.findLast((d) => d.day === day)?.balance ?? null);
        expect(result.map((b) => [b.day, b.balance])).toEqual(
          days.map((day, i) => [day, last[i]]).filter(([, balance]) => balance !== null),
        );
        if (days.length < documents.length) repeated += 1;
      }),
    );
    expect(repeated).toBeGreaterThan(50);
  });

  it("adding a document for a day changes the result for that day only", () => {
    let kept = 0;
    fc.assert(
      fc.property(documentsArb, documentArb, (documents, added) => {
        const others = (list: readonly LoanBalance[]) => list.filter((b) => b.day !== added.day);
        const [before, after] = [read(documents), read([...documents, added])];
        expect(others(after)).toEqual(others(before));
        expect(after.filter((b) => b.day === added.day).map((b) => b.balance)).toEqual(
          added.balance === null ? [] : [added.balance],
        );
        kept += others(before).length;
      }),
    );
    expect(kept).toBeGreaterThan(100);
  });

  it("changing the order of documents of different days, while those of each day keep theirs, changes nothing", () => {
    /** The same documents with the days in the order of `days`, and each day's documents in their own order. */
    const inOrderOf = (days: readonly IsoDate[], documents: readonly LoanBalanceDocument[]) => {
      const left = [...documents];
      return days.flatMap((day) =>
        left.splice(
          left.findIndex((d) => d.day === day),
          1,
        ),
      );
    };
    let changed = 0;
    fc.assert(
      fc.property(
        documentsArb.chain((documents) =>
          fc.record({
            documents: fc.constant(documents),
            days: fc.shuffledSubarray(
              documents.map((d) => d.day),
              { minLength: documents.length },
            ),
          }),
        ),
        ({ documents, days }) => {
          const moved = inOrderOf(days, documents);
          expect(moved).toHaveLength(documents.length);
          expect(read(moved)).toEqual(read(documents));
          if (moved.some((d, i) => d !== documents[i])) changed += 1;
        },
      ),
    );
    expect(changed).toBeGreaterThan(50);
  });
});

describe("MB12: picking a balance", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("latestLoanBalance gives null or an element of the list, and no other element has a later day on or before day", () => {
    let [found, none] = [0, 0];
    fc.assert(
      fc.property(
        balancesCaseArb,
        fc.nat(),
        fc.integer({ min: -40, max: 40 }),
        ({ balances }, pick, shift) => {
          const day = addDays(balances[pick % balances.length]?.day ?? "", shift);
          const latest = latestLoanBalance(balances, day);
          const candidates = balances.filter((b) => b.day <= day);
          if (latest === null) {
            expect(candidates).toEqual([]);
            none += 1;
            return;
          }
          expect(balances).toContainEqual(latest);
          expect(latest.day <= day).toBe(true);
          for (const b of candidates) expect(b.day <= latest.day).toBe(true);
          found += 1;
        },
      ),
    );
    expect(found).toBeGreaterThan(50);
    expect(none).toBeGreaterThan(3);
  });

  it("yearEndLoanBalance gives what latestLoanBalance gives for 31 December, or null when a payment can lie between", () => {
    const seen = { paidOff: 0, given: 0, beforePayment: 0, extra: 0, none: 0 };
    fc.assert(
      fc.property(
        balancesCaseArb,
        fc.nat(),
        fc.integer({ min: -1, max: 1 }),
        fc.option(fc.integer({ min: 0, max: 40 })),
        ({ loan: dated, balances }, pick, shift, extraDay) => {
          const year = Number(balances[pick % balances.length]?.day.slice(0, 4)) + shift;
          const last = `${String(year)}-12-31`;
          // Mostly one extra between 1 December and 10 January, in place of the extras of the case.
          const loan =
            extraDay === null
              ? dated
              : withDated(dated, {
                  extras: [extra(addDays(`${String(year)}-12-01`, extraDay), 1_000)],
                });
          const e = latestLoanBalance(balances, last);
          const result = yearEndLoanBalance(loan, balances, year);
          if (e === null) {
            expect(result).toBeNull();
            seen.none += 1;
          } else if (e.balance === 0) {
            expect(result).toEqual(e);
            seen.paidOff += 1;
          } else if (e.day < plannedPayment(`${String(year)}-12-01`, loan.payment_day, 0)) {
            expect(result).toBeNull();
            seen.beforePayment += 1;
          } else if (extrasBetween(loan, e.day, last).count > 0) {
            expect(result).toBeNull();
            seen.extra += 1;
          } else {
            expect(result).toEqual(e);
            seen.given += 1;
          }
        },
      ),
      { numRuns: 1000 },
    );
    for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThanOrEqual(5);
  });
});

describe("MB12: comparing balances", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("one element per balance, in the same order; element 1 is first and no other; element i depends on balances i − 1 and i only", () => {
    let longer = 0;
    fc.assert(
      fc.property(balancesCaseArb, (c) => {
        const result = compare(c);
        expect(result.map((x) => x.balance)).toEqual(c.balances);
        result.forEach((x, i) => {
          const from = c.balances[i - 1];
          if (from === undefined) {
            expect(x).toStrictEqual({ kind: "first", balance: c.balances[0] });
            return;
          }
          expect(x.kind).not.toBe("first");
          expect(x).toStrictEqual(comparePair(c, from, x.balance));
          if (i > 1) longer += 1;
        });
      }),
    );
    expect(longer).toBeGreaterThan(100);
  });

  it("each element follows the comparison rules, with the payment days listed one by one", () => {
    const seen = { zero: 0, noForecast: 0, rows: 0, late: 0 };
    fc.assert(
      fc.property(balancesCaseArb, (c) => {
        for (const x of compare(c)) {
          if (x.kind === "first") continue;
          const { from, balance: b } = x;
          if (from.balance === 0) {
            expect(x).toMatchObject({ kind: "compared", rows: 0, expected: 0, rateSteps: [] });
            seen.zero += 1;
            continue;
          }
          const schedule = loanScheduleFromConfig(c.loan, from.balance, from.day, c.facts);
          if (!schedule.ok) {
            expect(x).toStrictEqual({
              kind: "no-forecast",
              balance: b,
              from,
              error: schedule.error,
            });
            seen.noForecast += 1;
            continue;
          }
          const { input, rows, rateSteps } = schedule.value;
          let counted = 0;
          let lastDay = from.day;
          let before: number = from.balance;
          for (const row of rows) {
            const day = rowPaymentDay(c.loan, input, from.day, row.index);
            if (day > b.day) break;
            counted = row.index;
            lastDay = day;
            before = row.balanceAfter;
          }
          const late = extrasBetween(c.loan, lastDay, b.day);
          expect(x).toMatchObject({
            kind: "compared",
            rows: counted,
            expected: Math.max(0, before - late.sum),
          });
          expect((x as Compared).rateSteps).toEqual(rateSteps.filter((s) => s.fromRow <= counted));
          if (counted > 0) seen.rows += 1;
          if (late.count > 0 && before > 0) seen.late += 1;
        }
      }),
      { numRuns: 500 },
    );
    for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThanOrEqual(10);
  });

  it("expected is ≥ 0, difference is entered − expected exactly, and large is |difference| > tolerance", () => {
    const count = forEveryCompared(balancesCaseArb, (x, c) => {
      expectValidMoney(x.expected);
      expectValidMoney(x.difference);
      expect(x.expected).toBeGreaterThanOrEqual(0);
      expect(x.difference).toBe(x.balance.balance - x.expected);
      expect(x.large).toBe(Math.abs(x.difference) > c.loan.balance_tolerance_ore);
    });
    expect(count).toBeGreaterThan(100);
  });

  it("a balance that is its expected has difference 0; a difference of the tolerance is not large, and 1 øre more is", () => {
    const count = forEveryCompared(balancesCaseArb, (x, c) => {
      const tolerance = c.loan.balance_tolerance_ore;
      const entered = (balance: number) =>
        comparePair(c, x.from, { ...x.balance, balance: m(balance) });
      const { rows, expected, rateSteps } = x;
      const same = { kind: "compared", rows, expected, rateSteps };
      expect(entered(expected)).toMatchObject({ ...same, difference: 0, large: false });
      for (const sign of [1, -1]) {
        if (expected + sign * (tolerance + 1) < 0) continue;
        const difference = sign * tolerance;
        expect(entered(expected + difference)).toMatchObject({ ...same, large: false });
        expect(entered(expected + difference + sign)).toMatchObject({ ...same, large: true });
      }
    });
    expect(count).toBeGreaterThan(100);
  });

  it("a higher tolerance never makes a difference large that was not, and changes nothing else", () => {
    const seen = { stillLarge: 0, noLongerLarge: 0, neverLarge: 0 };
    fc.assert(
      fc.property(balancesCaseArb, fc.integer({ min: 0, max: 1_000_000_000 }), (c, other) => {
        const [low, high] = [c.loan.balance_tolerance_ore, m(other)].sort((a, b) => a - b);
        const withTolerance = (tolerance = m(0)) =>
          compare({ ...c, loan: { ...c.loan, balance_tolerance_ore: tolerance } });
        const [strict, lenient] = [withTolerance(low), withTolerance(high)];
        lenient.forEach((x, i) => {
          const y = strict[i];
          if (x.kind !== "compared" || y?.kind !== "compared") {
            expect(x).toEqual(y);
            return;
          }
          expect({ ...x, large: y.large }).toEqual(y);
          if (x.large) expect(y.large).toBe(true);
          if (x.large) seen.stillLarge += 1;
          else if (y.large) seen.noLongerLarge += 1;
          else seen.neverLarge += 1;
        });
      }),
    );
    for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThanOrEqual(5);
  });

  it("with rows 0 and no extra dated after from.day and up to b.day, expected is from.balance", () => {
    let checked = 0;
    forEveryCompared(balancesCaseArb, (x, c) => {
      if (x.rows > 0 || extrasBetween(c.loan, x.from.day, x.balance.day).count > 0) return;
      expect(x.expected).toBe(x.from.balance);
      if (x.from.balance > 0) checked += 1;
    });
    expect(checked).toBeGreaterThan(10);
  });

  it("payment form, rate 0, no holidays: expected is from.balance − n payments − the extras between, or 0, so each extra counts once", () => {
    const seen = { payments: 0, extras: 0, paidOff: 0 };
    forEveryCompared(plainPaymentCaseArb, (x, { loan }) => {
      const { from, balance: b } = x;
      const start = addDays(from.day, 1);
      let n = 0;
      while (plannedPayment(start, loan.payment_day, n) <= b.day) n += 1;
      const extras = extrasBetween(loan, from.day, b.day);
      const left = from.balance - n * (loan.monthly_payment_ore ?? 0) - extras.sum;
      expect(x.expected).toBe(Math.max(0, left));
      if (from.balance === 0) return;
      if (left <= 0) seen.paidOff += 1;
      else if (extras.count > 0) seen.extras += 1;
      else if (n > 0) seen.payments += 1;
    });
    for (const [what, n] of Object.entries(seen)) expect(n, what).toBeGreaterThanOrEqual(10);
  });
});

describe("MB12: pure and deterministic", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("the same frozen arguments give the same results twice, and no argument is changed", () => {
    fc.assert(
      fc.property(balancesCaseArb, (c) => {
        const { loan, balances, facts } = c;
        const before = structuredClone({ loan, balances, facts: allFacts(facts) });
        deepFreeze(loan);
        deepFreeze(balances);
        const day = balances[0]?.day ?? "";
        const documents = deepFreeze(balances.map((b) => ({ version: 1, ...b })).reverse());
        const all = () => ({
          compared: compare(c),
          latest: latestLoanBalance(balances, day),
          yearEnd: yearEndLoanBalance(loan, balances, Number(day.slice(0, 4))),
          read: readLoanBalances(loan, documents),
          created: createLoanBalance(loan, day, m(5), day),
        });
        const first = all();
        expect(first.read).toEqual({ ok: true, value: balances });
        expect(all()).toEqual(first);
        expect({ loan, balances, facts: allFacts(facts) }).toEqual(before);
      }),
    );
  });
});
