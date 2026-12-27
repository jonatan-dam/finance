// T026 planner Scenarios: the suggested budget (src/planner/SPEC.md § Rules › Budget; acceptance
// criteria P11, P12, P13, P14, and from T027 P31 and P33). Amounts are øre.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bpRate, errorOf, m, optionsB, pct, unwrap } from "../../tests/helpers/planner.js";
import { allocate, allocateByWeights, multiply } from "../core/index.js";
import {
  type Budget,
  type BudgetEdits,
  type Category,
  type PlannerOptions,
  suggestBudget,
} from "./index.js";

/** A category with past months in øre, oldest first. */
const category = (id: string, ...past: number[]): Category => ({
  id,
  label: `category ${id}`,
  pastMonthly: past.map(m),
});

/** Options with a fixed savings amount in øre. */
const saving = (ore: number, pastMonths = 3): PlannerOptions =>
  optionsB({ savings: { kind: "amount", monthly: m(ore) }, pastMonths });

type Input = { net: number; fixed?: number; debts?: number; categories?: readonly Category[] };

const trySuggest = (input: Input, options: PlannerOptions, edits: BudgetEdits = {}) =>
  suggestBudget(
    {
      netIncome: m(input.net),
      fixedCostsTotal: m(input.fixed ?? 0),
      debtCostsTotal: m(input.debts ?? 0),
      categories: input.categories ?? [],
    },
    options,
    edits,
  );

const suggest = (input: Input, options: PlannerOptions, edits: BudgetEdits = {}): Budget =>
  unwrap(trySuggest(input, options, edits));

const amounts = (b: Budget): number[] => b.categories.map((c) => c.amount);

describe("P11 savings", () => {
  it("an amount target is used as is", () => {
    const b = suggest({ net: 10_000, fixed: 1_000, debts: 2_000 }, saving(3_333));
    expect(b.available).toBe(7_000);
    expect(b.savings).toEqual({
      id: "savings",
      label: "Savings",
      amount: 3_333,
      edited: false,
      pastAverage: null,
    });
  });

  it("a percent target is the net income times the percent, rounded down", () => {
    for (const [net, percent] of [
      [10_009, "10"],
      [99_999, "12.5"],
      [9, "10"],
      [0, "10"],
      [10_000, "0"],
    ] as const) {
      const rate = pct(percent);
      const b = suggest({ net }, optionsB({ savings: { kind: "percent", percent: rate } }));
      expect(b.savings.amount, `${String(net)} at ${percent}`).toBe(
        multiply(m(net), rate, "floor"),
      );
    }
    expect(suggest({ net: 10_009 }, optionsB()).savings.amount).toBe(1_000);
  });

  it("the percent is of the net income, not of what is available", () => {
    expect(suggest({ net: 10_000, fixed: 5_000 }, optionsB()).savings.amount).toBe(1_000);
  });

  it("available below the target: savings are max(available, 0)", () => {
    const at = (fixed: number) => suggest({ net: 10_000, fixed }, saving(3_000));
    expect(at(7_000).savings.amount).toBe(3_000);
    expect(at(7_001).savings.amount).toBe(2_999);
    expect(at(10_000).savings.amount).toBe(0);
    expect(at(10_001).savings.amount).toBe(0);
    expect(at(10_001)).toMatchObject({ available: -1, shortfall: 1 });
  });
});

describe("P31 a negative net income with a percent savings target and no edits", () => {
  const cases: [string, Input][] = [
    ["1 øre below zero", { net: -1, categories: [category("a", 600), category("b", 200)] }],
    [
      "with fixed and debt costs",
      { net: -25_001, fixed: 1_000, debts: 200, categories: [category("a", 600)] },
    ],
    ["categories without past spending", { net: -25_001, categories: [category("a", 0)] }],
    ["no categories", { net: -25_001 }],
  ];
  it.each(cases)("%s: every line is 0 and shortfall is −available", (_, input) => {
    const b = suggest(input, optionsB());
    const available = input.net - (input.fixed ?? 0) - (input.debts ?? 0);
    expect(b.available).toBe(available);
    expect(b.savings).toMatchObject({ amount: 0, edited: false });
    expect(amounts(b)).toEqual((input.categories ?? []).map(() => 0));
    expect(b.unallocated).toBe(0);
    expect(b.shortfall).toBe(-available);
  });
});

describe("P12 pastAverage", () => {
  const average = (pastMonths: number, ...past: number[]) =>
    suggest({ net: 0, categories: [category("a", ...past)] }, saving(0, pastMonths)).categories[0]
      ?.pastAverage;

  it("uses only the last pastMonths months", () => {
    expect(average(3, 900, 200, 200, 200)).toBe(200);
    expect(average(1, 900, 200, 700)).toBe(700);
  });

  it("uses fewer months when the history is shorter", () => {
    expect(average(6, 100, 300)).toBe(200);
  });

  it("is the sum divided by the count, rounded up", () => {
    expect(average(3, 1, 1, 2)).toBe(2);
    expect(average(2, 1, 2)).toBe(2);
    expect(average(3, 0, 0, 1)).toBe(1);
    expect(average(3, 3, 3, 3)).toBe(3);
  });

  it("is 0 with no history", () => {
    expect(average(3)).toBe(0);
  });
});

describe("P13 the rest is split over the unlocked categories", () => {
  it("by allocateByWeights with the pastAverage weights, in plan order", () => {
    const categories = [category("a", 600), category("b", 200), category("c", 0), category("d", 1)];
    const b = suggest({ net: 10_007, categories }, saving(0));
    expect(b.categories.map((c) => c.id)).toEqual(["a", "b", "c", "d"]);
    expect(amounts(b)).toEqual(allocateByWeights(m(10_007), [600, 200, 0, 1]));
    expect(b).toMatchObject({ unallocated: 0, shortfall: 0 });
    expect(b.categories.every((c) => !c.edited)).toBe(true);
  });

  it("the weights are the rounded averages, not the sums", () => {
    // Sums 1 and 2 over 3 months: both averages round up to 1, so the split is even.
    const categories = [category("a", 0, 0, 1), category("b", 0, 1, 1)];
    expect(amounts(suggest({ net: 100, categories }, saving(0)))).toEqual([50, 50]);
  });

  it("a locked category takes no part: its value and its weight are left out", () => {
    const categories = [category("a", 300), category("b", 500), category("c", 100)];
    const b = suggest({ net: 1_001, categories }, saving(0), { categories: { b: m(1) } });
    expect(amounts(b)).toEqual([750, 1, 250]);
    expect(b.categories.map((c) => c.edited)).toEqual([false, true, false]);
    expect(b.categories.map((c) => c.pastAverage)).toEqual([300, 500, 100]);
  });

  it("all-zero weights split the rest with allocate", () => {
    const categories = [category("a", 0), category("b", 0), category("c", 0)];
    const b = suggest({ net: 1_001, categories }, saving(0));
    expect(amounts(b)).toEqual(allocate(m(1_001), 3));
  });

  it("all-zero weights of the unlocked categories, when a locked one has a weight", () => {
    const categories = [category("a", 700), category("b", 0), category("c", 0)];
    const b = suggest({ net: 101, categories }, saving(0), { categories: { a: m(0) } });
    expect(amounts(b)).toEqual([0, 51, 50]);
  });

  it("with no unlocked category the rest goes to unallocated", () => {
    expect(suggest({ net: 1_000 }, saving(100))).toMatchObject({
      categories: [],
      unallocated: 900,
      shortfall: 0,
    });
    const b = suggest({ net: 1_000, categories: [category("a", 5)] }, saving(100), {
      categories: { a: m(300) },
    });
    expect(b).toMatchObject({ unallocated: 600, shortfall: 0 });
  });
});

describe("P14 edited values", () => {
  const categories = [category("a", 600), category("b", 200), category("c", 200)];

  it("edited savings and category values appear unchanged with edited: true", () => {
    const b = suggest({ net: 10_000, categories }, saving(1_000), {
      savings: m(2_500),
      categories: { b: m(1_500) },
    });
    expect(b.savings).toMatchObject({ amount: 2_500, edited: true, pastAverage: null });
    expect(b.categories).toEqual([
      { id: "a", label: "category a", amount: 4_500, edited: false, pastAverage: 600 },
      { id: "b", label: "category b", amount: 1_500, edited: true, pastAverage: 200 },
      { id: "c", label: "category c", amount: 1_500, edited: false, pastAverage: 200 },
    ]);
  });

  it("an edit of 0 is an edit", () => {
    const b = suggest({ net: 1_000, categories }, saving(100), {
      savings: m(0),
      categories: { a: m(0) },
    });
    expect(b.savings).toMatchObject({ amount: 0, edited: true });
    expect(b.categories[0]).toMatchObject({ amount: 0, edited: true });
    expect(amounts(b)).toEqual([0, 500, 500]);
  });

  it("an edit equal to the suggestion is still marked as edited", () => {
    const b = suggest({ net: 1_000, categories }, saving(0), { categories: { a: m(600) } });
    expect(b.categories[0]).toMatchObject({ amount: 600, edited: true });
  });

  it("locked values above what is available: the others are 0 and shortfall is the missing amount", () => {
    const b = suggest({ net: 1_000, categories }, saving(300), { categories: { a: m(900) } });
    expect(b.savings).toMatchObject({ amount: 300, edited: false });
    expect(amounts(b)).toEqual([900, 0, 0]);
    expect(b).toMatchObject({ unallocated: 0, shortfall: 200 });
  });

  it("edited savings are kept when nothing is available", () => {
    const b = suggest({ net: 1_000, fixed: 1_500, categories }, saving(300), { savings: m(400) });
    expect(b.savings).toMatchObject({ amount: 400, edited: true });
    expect(b).toMatchObject({ available: -500, unallocated: 0, shortfall: 900 });
  });

  it("locked values exactly equal to what is available: no shortfall and nothing left", () => {
    const b = suggest({ net: 1_000, categories }, saving(100), { categories: { a: m(900) } });
    expect(amounts(b)).toEqual([900, 0, 0]);
    expect(b).toMatchObject({ unallocated: 0, shortfall: 0 });
  });

  it("an edit of a category that is not in the plan gives invalid-edit with its id", () => {
    const edits = { categories: { a: m(1), "cat-none": m(1) } };
    expect(errorOf(trySuggest({ net: 1_000, categories }, saving(0), edits))).toEqual({
      kind: "invalid-edit",
      id: "cat-none",
    });
  });

  it("a negative edit gives invalid-edit with the category id, or savings", () => {
    const negative = -1 as ReturnType<typeof m>;
    const run = (edits: BudgetEdits) =>
      errorOf(trySuggest({ net: 1_000, categories }, saving(0), edits));
    expect(run({ categories: { b: negative } })).toEqual({ kind: "invalid-edit", id: "b" });
    expect(run({ savings: negative })).toEqual({ kind: "invalid-edit", id: "savings" });
  });

  it("a category id that is also the name of an object member is not an edit", () => {
    // "constructor" matches the id rule, so a plain lookup in the edits record must not find it.
    const b = suggest({ net: 1_000, categories: [category("constructor", 5)] }, saving(0), {
      categories: {},
    });
    expect(b.categories).toEqual([
      {
        id: "constructor",
        label: "category constructor",
        amount: 1_000,
        edited: false,
        pastAverage: 5,
      },
    ]);
  });
});

describe("suggestBudget checks its options", () => {
  it("pastMonths below 1 or not an integer, and a negative savings target", () => {
    for (const pastMonths of [0, 1.5])
      expect(errorOf(trySuggest({ net: 1_000 }, saving(0, pastMonths)))).toEqual({
        kind: "invalid-options",
        field: "pastMonths",
      });
    const negative = optionsB({ savings: { kind: "percent", percent: pct("-1") } });
    expect(errorOf(trySuggest({ net: 1_000 }, negative))).toEqual({
      kind: "invalid-options",
      field: "savings",
    });
  });
});

describe("Budget invariants over generated totals, categories and edits", () => {
  const oreArb = fc.oneof(fc.constant(0), fc.nat(5_000_000));
  const inputArb = fc.nat(4).chain((months) =>
    fc.record({
      // A negative net income is possible in a direct suggestBudget call.
      net: fc.oneof(
        { weight: 3, arbitrary: oreArb },
        { weight: 1, arbitrary: fc.integer({ min: -5_000_000, max: -1 }) },
      ),
      fixed: oreArb,
      debts: oreArb,
      target: oreArb,
      pastMonths: fc.integer({ min: 1, max: 5 }),
      past: fc.array(fc.array(oreArb, { minLength: months, maxLength: months }), { maxLength: 4 }),
      locks: fc.array(fc.option(oreArb, { freq: 2 }), { minLength: 4, maxLength: 4 }),
      savings: fc.option(oreArb),
      // A percent savings target in hundredths of a percent; null means the amount `target`.
      percentBp: fc.option(fc.nat(10_000), { freq: 1 }),
    }),
  );

  it("P33 property: identity, signs, unallocated and shortfall rules, and unchanged edits", () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const { net, fixed, debts, target, pastMonths, past, locks, savings, percentBp } = input;
        const categories = past.map((months, i) => category(`cat-${String(i)}`, ...months));
        const locked = new Map(
          categories.flatMap((c, i) => {
            const v = locks[i] ?? null;
            return v === null ? [] : [[c.id, m(v)] as const];
          }),
        );
        const options: PlannerOptions =
          percentBp === null
            ? saving(target, pastMonths)
            : optionsB({ savings: { kind: "percent", percent: bpRate(percentBp) }, pastMonths });
        const b = suggest({ net, fixed, debts, categories }, options, {
          ...(savings === null ? {} : { savings: m(savings) }),
          categories: Object.fromEntries(locked),
        });
        const total = amounts(b).reduce((x, y) => x + y, 0);
        expect(fixed + debts + b.savings.amount + total + b.unallocated - b.shortfall).toBe(net);
        expect(b.available).toBe(net - fixed - debts);
        for (const x of [...amounts(b), b.savings.amount, b.unallocated, b.shortfall])
          expect(x).toBeGreaterThanOrEqual(0);
        const unlocked = b.categories.filter((c) => !c.edited);
        if (b.unallocated > 0) expect(unlocked).toEqual([]);
        // Unedited savings stay above 0 when an edited category causes the shortfall (example E4).
        if (b.shortfall > 0) {
          expect(unlocked.every((c) => c.amount === 0)).toBe(true);
          expect(b.savings.amount === 0 || b.savings.edited || locked.size > 0).toBe(true);
        }
        for (const c of b.categories) {
          expect(c.edited).toBe(locked.has(c.id));
          if (locked.has(c.id)) expect(c.amount).toBe(locked.get(c.id));
        }
        expect(b.savings.edited).toBe(savings !== null);
        if (savings !== null) expect(b.savings.amount).toBe(savings);
      }),
    );
  });

  it("property: with a fixed savings amount and no edits, a higher net income never lowers savings or the category total", () => {
    fc.assert(
      fc.property(inputArb, oreArb, ({ net, fixed, debts, target, pastMonths, past }, raise) => {
        const categories = past.map((months, i) => category(`cat-${String(i)}`, ...months));
        const run = (n: number) =>
          suggest({ net: n, fixed, debts, categories }, saving(target, pastMonths));
        const [low, high] = [run(net), run(net + raise)];
        const total = (b: Budget) => amounts(b).reduce((x, y) => x + y, 0);
        expect(high.savings.amount).toBeGreaterThanOrEqual(low.savings.amount);
        expect(total(high)).toBeGreaterThanOrEqual(total(low));
      }),
    );
  });
});
