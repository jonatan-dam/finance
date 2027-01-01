// T170 planner baseline: one property test for each of src/planner-baseline/SPEC.md § Invariants. The generated inputs
// and the reference for the place of a record are in tests/helpers/stored-baseline-worlds.ts. The seeds are fixed, so the
// counts of what the inputs reached are the same in every run. That the function reads no clock and no store is in
// planner-baseline.imports.test.ts. Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney, safeIntArb } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { optionsB, plannerData, tryEvaluate } from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  build,
  categoryRule,
  configOf,
  FIRST,
  inputOf,
  rec,
  restOf,
  spentOn,
  storedOf,
  tryBuild,
} from "../../tests/helpers/stored-baseline.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  countedRecords,
  referencePlaces,
  worldArb,
} from "../../tests/helpers/stored-baseline-worlds.js";
import type { BaselineInput, BaselineList, StoredBaseline } from "./index.js";

const LIMIT_MS = 60_000;
const params = (seed: number, numRuns = 500) => ({ seed, numRuns });

const total = (amounts: readonly number[]): bigint => amounts.reduce((a, b) => a + BigInt(b), 0n);

/** The totals of `origin.stored` in one list, replaced items included. */
const storedTotals = (r: StoredBaseline, list: BaselineList) =>
  r.items.flatMap(({ list: of, origin }) =>
    of === list && origin.kind !== "loan" && origin.stored !== null ? [origin.stored] : [],
  );
const totalOf = (r: StoredBaseline, list: BaselineList): bigint =>
  total(storedTotals(r, list).flatMap(({ totals }) => totals));

/** Counts what the generated inputs reached; every name must have been seen at least once. */
function counter<K extends string>(...names: readonly K[]) {
  const seen = new Map<K, number>(names.map((name) => [name, 0]));
  return {
    add: (name: K, n = 1) => seen.set(name, (seen.get(name) ?? 0) + n),
    expectAll: () => {
      for (const [name, n] of seen)
        expect(n, `no generated input with: ${name}`).toBeGreaterThan(0);
    },
  };
}

describe("§ Invariants: each record once", () => {
  it(
    "the amounts of the counted records are incomes - costs - categories + moneyIn + transfers + loanPayments",
    () => {
      const seen = counter("counted months", "transfers", "loan payments", "money in", "replaced");
      fc.assert(
        fc.property(worldArb({ everyMonth: true }), (input) => {
          const result = build(input);
          if (result.rest === null) return;
          const { transfers, loanPayments, moneyIn } = result.rest;
          expect(total(countedRecords(input, result).map(({ record }) => record.amount))).toBe(
            totalOf(result, "incomes") -
              totalOf(result, "fixedCosts") -
              totalOf(result, "categories") +
              total(moneyIn) +
              BigInt(transfers.amount) +
              BigInt(loanPayments.amount),
          );
          seen.add("counted months");
          seen.add("transfers", transfers.records);
          seen.add("loan payments", loanPayments.records);
          if (moneyIn.some((x) => x > 0)) seen.add("money in");
          if (result.items.some(({ origin }) => origin.kind === "manual" && origin.stored !== null))
            seen.add("replaced");
        }),
        params(17001),
      );
      seen.expectAll();
    },
    LIMIT_MS,
  );
});

describe("§ Invariants: money out is never dropped", () => {
  it(
    "every record with money out is in transfers, loanPayments, a fixed cost or a category",
    () => {
      const seen = counter("transfers", "loan payments", "fixed costs", "categories");
      fc.assert(
        fc.property(worldArb({ everyMonth: true, onlyMoneyOut: true }), (input) => {
          const result = build(input);
          if (result.rest === null) return;
          const { transfers, loanPayments, moneyIn } = result.rest;
          const records = countedRecords(input, result);
          const costs = storedTotals(result, "fixedCosts").reduce((n, s) => n + s.records, 0);
          const categories = storedTotals(result, "categories").reduce((n, s) => n + s.records, 0);
          expect(transfers.records + loanPayments.records + costs + categories).toBe(
            records.length,
          );
          expect(
            totalOf(result, "fixedCosts") +
              totalOf(result, "categories") -
              BigInt(transfers.amount) -
              BigInt(loanPayments.amount),
          ).toBe(0n - total(records.map(({ record }) => record.amount)));
          expect(total(moneyIn)).toBe(0n);
          expect(totalOf(result, "incomes")).toBe(0n);
          seen.add("transfers", transfers.records);
          seen.add("loan payments", loanPayments.records);
          seen.add("fixed costs", costs);
          seen.add("categories", categories);
        }),
        params(17002),
      );
      seen.expectAll();
    },
    LIMIT_MS,
  );
});

describe("§ Invariants: doubtful money in", () => {
  it(
    "is in moneyIn and in no total of an item, whatever the rules are",
    () => {
      const seen = counter(
        ...(["unclear-loan", "loan-without-debt", "ambiguous-transfer"] as const),
        ...(["a rule fits it", "an item"] as const),
      );
      fc.assert(
        fc.property(worldArb({ everyMonth: true }), (input) => {
          const result = build(input);
          if (result.months.kind === "none") return;
          const { months } = result.months;
          const places = referencePlaces(input, result);
          const amounts = (place: string, month: string) =>
            total(
              places
                .filter((p) => p.place === place && p.month === month)
                .map(({ record }) => record.amount),
            );
          expect(restOf(result).moneyIn.map(BigInt)).toEqual(
            months.map((month) => amounts("rest.moneyIn", month)),
          );
          for (const { list, id, origin } of result.items) {
            if (origin.kind === "loan" || origin.stored === null) continue;
            const sign = list === "incomes" ? 1n : -1n;
            expect(origin.stored.totals.map(BigInt), `${list} ${id}`).toEqual(
              months.map((month) => sign * amounts(`${list} ${id}`, month)),
            );
            seen.add("an item");
          }
          for (const { doubtful, record } of places) {
            if (doubtful === null || record.amount < 0) continue;
            seen.add(doubtful);
            if (/inc-|fc-|cat-/.test(record.description)) seen.add("a rule fits it");
          }
          for (const reason of [
            "unclear-loan",
            "loan-without-debt",
            "ambiguous-transfer",
          ] as const) {
            const of = places.filter((p) => p.doubtful === reason).map(({ record }) => record);
            const found = restOf(result).doubtful.find((d) => d.reason === reason);
            expect(found?.records ?? 0, reason).toBe(of.length);
            expect(BigInt(found?.amount ?? 0), reason).toBe(total(of.map(({ amount }) => amount)));
          }
        }),
        params(17003),
      );
      seen.expectAll();
    },
    LIMIT_MS,
  );
});

describe("§ Invariants: the same input gives the same result, and no argument changes", () => {
  it(
    "the order of the records within an account never changes the result",
    () => {
      const seen = counter(
        ...([
          "another order",
          "a pair",
          "an ambiguous transfer",
          "an item of many records",
        ] as const),
      );
      const arb = worldArb().chain((input) =>
        fc
          .tuple(
            ...input.accounts.map(({ records }) =>
              fc.shuffledSubarray([...records], { minLength: records.length }),
            ),
          )
          .map((orders) => ({ input, orders })),
      );
      fc.assert(
        fc.property(arb, ({ input, orders }) => {
          const shuffled: BaselineInput = {
            ...input,
            accounts: input.accounts.map((a, i) => ({ ...a, records: orders[i] ?? [] })),
          };
          const result = build(input);
          expect(build(shuffled)).toEqual(result);
          if (orders.some((o, i) => o.some((r, n) => r !== input.accounts[i]?.records[n])))
            seen.add("another order");
          if ((result.rest?.transfers.records ?? 0) > 0) seen.add("a pair");
          if (storedTotals(result, "incomes").some(({ records }) => records > 3))
            seen.add("an item of many records");
          if (result.rest?.doubtful.some((d) => d.reason === "ambiguous-transfer") === true)
            seen.add("an ambiguous transfer");
        }),
        params(17004),
      );
      seen.expectAll();
    },
    LIMIT_MS,
  );

  it(
    "a second call gives the same result, and the input is as it was",
    () => {
      fc.assert(
        fc.property(worldArb(), (input) => {
          const before = structuredClone(input);
          // `build` freezes the input in depth, so a write to it throws.
          const first = build(input);
          expect(build(structuredClone(before))).toEqual(first);
          expect(input).toEqual(before);
        }),
        params(17005),
      );
    },
    LIMIT_MS,
  );
});

describe("§ Invariants: the amounts of the plan", () => {
  it(
    "every amount is whole øre and at least 0, and all categories have historyMonths months",
    () => {
      const seen = counter("counted months", "no months", "a total below 0", "a cut history");
      fc.assert(
        fc.property(worldArb(), (input) => {
          const { plan, historyMonths, items, months } = build(input);
          for (const amount of [
            ...plan.incomes.map((i) => i.amount.monthly),
            ...plan.fixedCosts.map((c) => c.monthly),
            ...plan.categories.flatMap((c) => c.pastMonthly),
          ]) {
            expectValidMoney(amount);
            expect(amount).toBeGreaterThanOrEqual(0);
          }
          if (months.kind === "none") {
            seen.add("no months");
            return;
          }
          seen.add("counted months");
          for (const { pastMonthly } of plan.categories)
            expect(pastMonthly).toHaveLength(historyMonths ?? -1);
          if (historyMonths !== months.months.length) seen.add("a cut history");
          for (const { origin } of items)
            if (origin.kind === "records" && origin.stored.totals.some((t) => t < 0))
              seen.add("a total below 0");
        }),
        params(17006),
      );
      seen.expectAll();
    },
    LIMIT_MS,
  );

  it(
    "sums are exact over the whole range: amount-out-of-range exactly when a month's total is outside it",
    () => {
      const seen = counter("in range", "out of range", "a partial sum out of range");
      const MAX = BigInt(Number.MAX_SAFE_INTEGER);
      const outside = (n: bigint) => n > MAX || n < -MAX;
      const config = configOf({ categories: [categoryRule("cat-1", { account: "acc-001" })] });
      fc.assert(
        fc.property(fc.array(safeIntArb, { maxLength: 6 }), (amounts) => {
          const records = [FIRST, ...amounts.map((amount) => rec("2026-03-10", amount))];
          const result = tryBuild(inputOf(config, { records }));
          const expected = 0n - total(amounts);
          if (outside(expected)) {
            expect(result).toEqual({ ok: false, error: { kind: "amount-out-of-range" } });
            seen.add("out of range");
            return;
          }
          if (!result.ok) expect.fail("the total is in range");
          expect(storedOf(result.value, "categories", "cat-1").totals.map(BigInt)).toEqual([
            0n,
            expected,
            0n,
          ]);
          expect(BigInt(spentOn(result.value, "cat-1")[1] ?? -1)).toBe(
            expected < 0n ? 0n : expected,
          );
          seen.add("in range");
          if (amounts.some((_, i) => outside(total(amounts.slice(0, i)))))
            seen.add("a partial sum out of range");
        }),
        params(17007, 1000),
      );
      seen.expectAll();
    },
    LIMIT_MS,
  );
});

describe("§ Invariants: items and absent", () => {
  it(
    "items has one entry per item of the plan in its order, and each loan and rule is in items or in absent, never in both",
    () => {
      const seen = counter("no-months", "only-special-months", "a loan without a debt", "by hand");
      fc.assert(
        fc.property(worldArb(), (input) => {
          const { plan, items, absent } = build(input);
          const LISTS = ["incomes", "debts", "fixedCosts", "categories", "borrowers"] as const;
          expect(items.map(({ list, id }) => `${list} ${id}`)).toEqual(
            LISTS.flatMap((list) => plan[list].map(({ id }) => `${list} ${id}`)),
          );
          const { config } = input;
          const rules = config.planner_baseline;
          const configured = [
            ...config.loans.map(({ id }) => `debts ${id}`),
            ...(rules?.incomes ?? []).map(({ id }) => `incomes ${id}`),
            ...(rules?.fixed_costs ?? []).map(({ id }) => `fixedCosts ${id}`),
            ...(rules?.categories ?? []).map(({ id }) => `categories ${id}`),
          ];
          const present = items.map(({ list, id }) => `${list} ${id}`);
          const missing = absent.map(({ list, id }) => `${list} ${id}`);
          expect(missing).toEqual(configured.filter((name) => !present.includes(name)));
          for (const { list, reason } of absent) {
            if (list === "debts") seen.add("a loan without a debt");
            else seen.add(reason);
          }
          if (items.some(({ origin }) => origin.kind === "manual")) seen.add("by hand");
        }),
        params(17008),
      );
      seen.expectAll();
    },
    LIMIT_MS,
  );

  it(
    "a debt, its day and its rate with the label are in the result as they came in",
    () => {
      const seen = counter("fact", "config", "replaced by hand");
      fc.assert(
        fc.property(worldArb(), (input) => {
          const { plan, items } = build(input);
          const byHand = input.manual.debts.map(({ id }) => id);
          const kept = input.debts.debts.filter(({ debt }) => !byHand.includes(debt.id));
          expect(plan.debts).toEqual([...input.manual.debts, ...kept.map(({ debt }) => debt)]);
          expect(items.filter(({ origin }) => origin.kind === "loan")).toEqual(
            kept.map(({ debt, balanceDay, rate }) => ({
              list: "debts",
              id: debt.id,
              origin: { kind: "loan", balanceDay, rate },
              notes: [],
            })),
          );
          for (const { rate } of kept) seen.add(rate.source);
          if (kept.length < input.debts.debts.length) seen.add("replaced by hand");
        }),
        params(17009),
      );
      seen.expectAll();
    },
    LIMIT_MS,
  );
});

describe("§ Invariants: the planner accepts the baseline", () => {
  it(
    "with nothing entered by hand and debts that the planner accepts, evaluateScenario gives a result",
    () => {
      const seen = counter("counted months", "no months", "a debt", "no debt");
      const data = plannerData();
      fc.assert(
        fc.property(worldArb({ nothingByHand: true }), (input) => {
          const { plan, months } = build(input);
          const pastMonths = input.config.planner?.past_spending_months ?? 1;
          const result = tryEvaluate([], { plan, data, options: optionsB({ pastMonths }) });
          expect(result.ok ? null : result.error).toBeNull();
          seen.add(months.kind === "none" ? "no months" : "counted months");
          seen.add(plan.debts.length > 0 ? "a debt" : "no debt");
        }),
        params(17010),
      );
      seen.expectAll();
    },
    LIMIT_MS,
  );
});
