// T173 planner baseline: the invariants of src/planner-baseline/SPEC.md § Invariants of the second part that are about
// `baselineDebts`. The seeds are fixed, so the counts of what the inputs reached are the same in every run. That the
// module reads no clock is in planner-baseline.imports.test.ts. Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { entered, LOAN_1, LOAN_2 } from "../../tests/helpers/baseline-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { factRate, fxIndex } from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { configOf, inputOf, m, pct, tryBuild } from "../../tests/helpers/stored-baseline.js";
import type { LoanConfig } from "../config/index.js";
import type { IsoDate } from "../core/index.js";
import { amortisationSchedule, scheduleFromPayment } from "../loans/index.js";
import type { Debt } from "../planner/index.js";
import type { BaselineData, LoanDebts } from "./index.js";
import { baselineDebts } from "./index.js";

const LIMIT_MS = 60_000;
const params = (seed: number) => ({ seed, numRuns: 500 });
const FX = fxIndex();

type LoanCase = {
  readonly loan: LoanConfig;
  readonly balances: BaselineData["loans"][number];
};
type Case = { readonly cases: readonly LoanCase[]; readonly today: IsoDate };

const pad = (n: number) => String(n).padStart(2, "0");
/** A day from 2030-01-01 to 2031-04-28, by its number: 28 days in each month. */
const dayOf = (n: number): IsoDate => {
  const month = Math.floor(n / 28);
  return `${String(2030 + Math.floor(month / 12))}-${pad((month % 12) + 1)}-${pad((n % 28) + 1)}`;
};
const LAST_DAY = 16 * 28 - 1;

/** Strictly rising days with a value each. */
const datedArb = <T>(value: fc.Arbitrary<T>, maxLength: number) =>
  fc
    .uniqueArray(fc.tuple(fc.nat(LAST_DAY), value), { maxLength, selector: ([n]) => n })
    .map((list) => list.toSorted(([a], [b]) => a - b).map(([n, v]) => [dayOf(n), v] as const));

const amountArb = fc.oneof(
  { weight: 1, arbitrary: fc.constant(0) },
  { weight: 1, arbitrary: fc.constant(Number.MAX_SAFE_INTEGER) },
  { weight: 6, arbitrary: fc.integer({ min: 1, max: 1_000_000_000 }) },
);

const rateArb = fc.oneof(
  fc.constantFrom("0", "3.5", "6").map((p) => ({ source: "config", value: pct(p) }) as const),
  fc
    .constantFrom("example.loan_rate", "example.open_rate", "example.neg_rate", "example.none")
    .map(factRate),
);

const loanArb = (id: string): fc.Arbitrary<LoanCase> =>
  fc
    .record({
      form: fc.constantFrom("payment", "annuity", "serial"),
      payment: fc.integer({ min: 1, max: 50_000_000 }),
      term: fc.oneof(fc.integer({ min: 1, max: 24 }), fc.integer({ min: 1_190, max: 1_220 })),
      start: fc.nat(200),
      payment_day: fc.integer({ min: 1, max: 31 }),
      rate: rateArb,
      fee: fc.constantFrom(0, 5_000),
      max_schedule_rows: fc.constantFrom(1, 1_200, 2_000),
      after_payment_holiday: fc.constantFrom("extend", "keep-end"),
      after_extra_payment: fc.constantFrom("keep-term", "keep-payment"),
      holidays: datedArb(fc.constantFrom("full", "principal"), 4),
      extras: datedArb(fc.integer({ min: 1, max: 1_000_000 }), 2),
      principal: fc.option(fc.integer({ min: 1, max: 1_000_000 })),
      balances: datedArb(amountArb, 3),
    })
    .map((g) => {
      const base: LoanConfig =
        g.form === "payment"
          ? { ...LOAN_1, monthly_payment_ore: m(g.payment) }
          : {
              ...LOAN_2,
              amortisation: g.form === "serial" ? "serial" : "annuity",
              term_months: g.term,
              start_date: dayOf(g.start),
            };
      const loan: LoanConfig = {
        ...base,
        ...(g.principal === null ? {} : { principal_ore: m(g.principal) }),
        id,
        rate: g.rate,
        payment_day: g.payment_day,
        fees_per_payment_ore: m(g.fee),
        max_schedule_rows: g.max_schedule_rows,
        after_payment_holiday: g.after_payment_holiday,
        after_extra_payment: g.after_extra_payment,
        // Pairs of rising days, so that no two holidays overlap.
        payment_holidays: g.holidays.flatMap(([from, kind], i) => {
          const next = g.holidays[i + 1];
          return i % 2 === 0 && next !== undefined ? [{ from, to: next[0], kind }] : [];
        }),
        extra_payments: g.extras.map(([date, amount]) => ({ date, amount_ore: m(amount) })),
      };
      return { loan, balances: entered(id, ...g.balances) };
    });

const caseArb: fc.Arbitrary<Case> = fc.record({
  cases: fc
    .nat(3)
    .chain((n) =>
      fc.tuple(...Array.from({ length: n }, (_, i) => loanArb(`loan-${String(i + 1)}`))),
    ),
  today: fc.nat(LAST_DAY).map(dayOf),
});

const debtsOf = ({ cases, today }: Case): LoanDebts =>
  baselineDebts(
    deepFreeze(cases.map(({ loan }) => loan)),
    deepFreeze(cases.map(({ balances }) => balances)),
    FX,
    today,
  );

/** The schedule that the planner builds from a debt (§ Debts from the loans, "The schedule of line 5"). */
const scheduleOf = ({ balance, annualRate, amortisation, term, feePerPayment }: Debt) =>
  term.kind === "payment"
    ? scheduleFromPayment(balance, annualRate, term.payment, feePerPayment)
    : amortisationSchedule({
        principal: balance,
        annualRate,
        termMonths: term.months,
        amortisation,
        feePerPayment,
      });

describe("§ Invariants of the second part: the debts", () => {
  it(
    "each loan is in exactly one list, both in the order of the loans, and buildBaseline accepts the result",
    () => {
      const seen = new Map<string, number>();
      const add = (name: string) => seen.set(name, (seen.get(name) ?? 0) + 1);
      fc.assert(
        fc.property(caseArb, (input) => {
          const result = debtsOf(input);
          const ids = input.cases.map(({ loan }) => loan.id);
          const inDebts = result.debts.map(({ debt }) => debt.id);
          const inAbsent = result.absent.map(({ loanId }) => loanId);
          expect([...inDebts, ...inAbsent].sort()).toEqual(ids);
          expect(inDebts).toEqual(ids.filter((id) => inDebts.includes(id)));
          expect(inAbsent).toEqual(ids.filter((id) => inAbsent.includes(id)));
          const config = configOf({ loans: input.cases.map(({ loan }) => loan) });
          const baseline = inputOf(config, { today: input.today });
          expect(() => tryBuild({ ...baseline, debts: result })).not.toThrow();
          for (const { reason } of result.absent) add(reason);
          for (const { debt } of result.debts) add(debt.term.kind);
        }),
        params(1_732),
      );
      expect([...seen.keys()].sort()).toEqual([
        ...["months", "no-balance", "no-rate", "no-schedule", "paid-off", "payment", "term-ended"],
      ]);
    },
    LIMIT_MS,
  );

  it(
    "a debt has an entered balance on or before today, unchanged and above 0, and never principal_ore",
    () => {
      let debts = 0;
      fc.assert(
        fc.property(caseArb, (input) => {
          const result = debtsOf(input);
          for (const { debt, balanceDay } of result.debts) {
            debts += 1;
            const own = input.cases.find(({ loan }) => loan.id === debt.id)?.balances.balances;
            expect(own).toContainEqual({ loanId: debt.id, day: balanceDay, balance: debt.balance });
            expect(balanceDay <= input.today).toBe(true);
            expect(debt.balance).toBeGreaterThan(0);
          }
          const others = input.cases.map((c) => ({
            ...c,
            loan: { ...c.loan, principal_ore: m(987_654_321) },
          }));
          expect(debtsOf({ ...input, cases: others })).toStrictEqual(result);
        }),
        params(1_733),
      );
      expect(debts).toBeGreaterThan(0);
    },
    LIMIT_MS,
  );

  it(
    "for every debt, the schedule that the planner builds from it succeeds",
    () => {
      const seen = { months: 0, payment: 0 };
      fc.assert(
        fc.property(caseArb, (input) => {
          for (const { debt } of debtsOf(input).debts) {
            seen[debt.term.kind] += 1;
            expect(scheduleOf(debt).ok).toBe(true);
          }
        }),
        params(1_734),
      );
      expect(seen.months).toBeGreaterThan(0);
      expect(seen.payment).toBeGreaterThan(0);
    },
    LIMIT_MS,
  );

  it(
    "one loan never changes the result of another, and the same input gives the same result",
    () => {
      let several = 0;
      fc.assert(
        fc.property(caseArb, (input) => {
          const alone = input.cases.map((c) => debtsOf({ ...input, cases: [c] }));
          const result = debtsOf(input);
          expect(result).toStrictEqual({
            debts: alone.flatMap(({ debts }) => debts),
            absent: alone.flatMap(({ absent }) => absent),
          });
          expect(debtsOf(input)).toStrictEqual(result);
          if (result.debts.length > 0 && result.absent.length > 0) several += 1;
        }),
        params(1_735),
      );
      expect(several).toBeGreaterThan(0);
    },
    LIMIT_MS,
  );
});
