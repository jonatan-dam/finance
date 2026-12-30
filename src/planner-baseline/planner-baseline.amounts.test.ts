// T170 planner baseline: the monthly amounts (src/planner-baseline/SPEC.md § Monthly amounts; acceptance criteria
// PB7, PB8 and PB9). Every value is synthetic. The counted months are February to April 2026 unless a test says so.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  absentIds,
  amountOf,
  baselineOf,
  categoryRule,
  type ConfigOver,
  costRule,
  incomeRule,
  itemOf,
  loanOf,
  manualCategory,
  manualIncome,
  MONTHS,
  named,
  rec,
  restOf,
  spentOn,
  storedOf,
  type TestRecord,
} from "../../tests/helpers/stored-baseline.js";
import type { IncomeRuleConfig } from "../config/index.js";
import type { BaselineItem, BaselineNote, StoredBaseline } from "./index.js";

const PAYER = { name: "EXAMPLE PAYER" };
const SHOP = { name: "EXAMPLE SHOP" };

/** Records of these amounts on the 10th, 11th, … of February, March and April. */
const inMonths = (
  over: { readonly name: string },
  ...months: readonly (readonly number[])[]
): TestRecord[] =>
  months.flatMap((amounts, i) =>
    amounts.map((amount, n) => rec(`${MONTHS[i] ?? ""}-${String(10 + n)}`, amount, over)),
  );

const notesOf = (r: StoredBaseline, list: BaselineItem["list"], id: string) =>
  itemOf(r, list, id).notes;

describe("PB7 the amount of an income", () => {
  const income = (
    rule: Partial<IncomeRuleConfig>,
    months: readonly (readonly number[])[],
    config: ConfigOver = {},
  ) =>
    baselineOf(
      { incomes: [incomeRule("inc-1", named("PAYER"), rule)], ...config },
      inMonths(PAYER, ...months),
    );

  it.each([
    [[[100], [100], [100]], 100],
    [[[100], [100], [101]], 100],
    [[[100], [101], [101]], 100],
    [[[101], [101], [101]], 101],
    [[[1], [1], []], 0],
  ])("average of %j is %i: rounded down", (months, expected) => {
    expect(amountOf(income({}, months), "incomes", "inc-1")).toBe(expected);
  });

  it("the plan has a net income with the id and label of the rule, and the item its totals", () => {
    const result = income({}, [[3000], [3000], [3100]]);
    expect(result.plan.incomes).toEqual([
      { id: "inc-1", label: "label inc-1", amount: { kind: "net", monthly: 3033 } },
    ]);
    expect(itemOf(result, "incomes", "inc-1")).toEqual({
      list: "incomes",
      id: "inc-1",
      origin: {
        kind: "records",
        stored: { months: MONTHS, totals: [3000, 3000, 3100], records: 3 },
        monthly: "average",
      },
      notes: [],
    });
  });

  it("newest is the total of the newest month", () => {
    const result = income({ monthly: "newest" }, [[3000], [3000], [3100]]);
    expect(amountOf(result, "incomes", "inc-1")).toBe(3100);
    expect(itemOf(result, "incomes", "inc-1")).toMatchObject({
      origin: {
        stored: { months: ["2026-04"], totals: [3100], records: 1 },
        monthly: "newest",
      },
      notes: [],
    });
  });

  it("a month with two payments: average spreads them, newest takes both", () => {
    const early = income({}, [[3000], [3000, 3000], []]);
    expect(amountOf(early, "incomes", "inc-1")).toBe(3000);
    expect(storedOf(early, "incomes", "inc-1")).toMatchObject({
      totals: [3000, 6000, 0],
      records: 3,
    });
    const twice = income({ monthly: "newest" }, [[3000], [], [3000, 3100]]);
    expect(amountOf(twice, "incomes", "inc-1")).toBe(6100);
    expect(storedOf(twice, "incomes", "inc-1").records).toBe(2);
  });

  it("a month without a payment counts as 0", () => {
    const gap = income({}, [[3000], [], [3000]]);
    expect(amountOf(gap, "incomes", "inc-1")).toBe(2000);
    expect(notesOf(gap, "incomes", "inc-1")).toEqual([]);
    const none = income({ monthly: "newest" }, [[3000], [3000], []]);
    expect(amountOf(none, "incomes", "inc-1")).toBe(0);
  });

  it.each(["average", "newest"] as const)(
    "the notes no-records and none-in-newest-month look at all months of the average (%s)",
    (monthly) => {
      const notes = (months: readonly number[][]) =>
        notesOf(income({ monthly }, months), "incomes", "inc-1");
      expect(notes([[], [], []])).toEqual(["no-records"]);
      expect(notes([[3000], [], []])).toEqual(["none-in-newest-month"]);
      expect(notes([[], [], [3000]])).toEqual([]);
      expect(amountOf(income({ monthly }, [[], [], []]), "incomes", "inc-1")).toBe(0);
    },
  );

  describe("special months", () => {
    const YEAR_END: ConfigOver = { from: "2025-11-01", wanted: 4 };
    /** One payment in each counted month: November and December 2025 and January 2026. */
    const pay = [
      rec("2025-11-10", 4000, PAYER),
      rec("2025-12-10", 1000, PAYER),
      rec("2026-01-10", 3000, PAYER),
    ];
    const overNewYear = (config: ConfigOver, rule: Partial<IncomeRuleConfig> = {}) =>
      baselineOf(
        { ...YEAR_END, incomes: [incomeRule("inc-1", named("PAYER"), rule)], ...config },
        pay,
        { today: "2026-02-03", importedTo: "2026-02-03" },
      );

    it("the holiday-pay month is left out, and counted with special_months count", () => {
      const months = [[3000], [9000], [3200]];
      const out = income({}, months, { holidayPayMonth: 3 });
      expect(amountOf(out, "incomes", "inc-1")).toBe(3100);
      expect(storedOf(out, "incomes", "inc-1")).toEqual({
        months: ["2026-02", "2026-04"],
        totals: [3000, 3200],
        records: 2,
      });
      // The rule still takes the record of the special month: it is nowhere else.
      expect(restOf(out).moneyIn).toEqual([0, 0, 0]);
      const counted = income({ special_months: "count" }, months, { holidayPayMonth: 3 });
      expect(amountOf(counted, "incomes", "inc-1")).toBe(5066);
      expect(storedOf(counted, "incomes", "inc-1").months).toEqual(MONTHS);
    });

    it("the half-tax month is left out: 11 or 12", () => {
      expect(amountOf(overNewYear({ halfTaxMonth: 11 }), "incomes", "inc-1")).toBe(2000);
      expect(amountOf(overNewYear({ halfTaxMonth: 12 }), "incomes", "inc-1")).toBe(3500);
      const both = overNewYear({ holidayPayMonth: 12, halfTaxMonth: 11 });
      expect(storedOf(both, "incomes", "inc-1")).toEqual({
        months: ["2026-01"],
        totals: [3000],
        records: 1,
      });
      const counted = overNewYear({ halfTaxMonth: 11 }, { special_months: "count" });
      expect(amountOf(counted, "incomes", "inc-1")).toBe(2666);
    });

    it("a special month is left out also when its total is 0", () => {
      const months = [[3000], [], [3000]];
      expect(amountOf(income({}, months, { holidayPayMonth: 3 }), "incomes", "inc-1")).toBe(3000);
    });

    it("newest is then the newest month that is left, and so is that of the notes", () => {
      const rule = { monthly: "newest" } as const;
      const result = income(rule, [[3000], [3100], [9000]], { holidayPayMonth: 4 });
      expect(amountOf(result, "incomes", "inc-1")).toBe(3100);
      expect(storedOf(result, "incomes", "inc-1").months).toEqual(["2026-03"]);
      expect(notesOf(result, "incomes", "inc-1")).toEqual([]);
      const noneInMarch = income({}, [[3000], [], [9000]], { holidayPayMonth: 4 });
      expect(notesOf(noneInMarch, "incomes", "inc-1")).toEqual(["none-in-newest-month"]);
      const onlySpecial = income({}, [[], [], [9000]], { holidayPayMonth: 4 });
      expect(notesOf(onlySpecial, "incomes", "inc-1")).toEqual(["no-records"]);
    });

    it("with special months only, the income is absent with only-special-months", () => {
      const config = { wanted: 1, holidayPayMonth: 4 };
      const result = income({}, [[], [], [9000]], config);
      expect(absentIds(result.absent)).toEqual(["incomes inc-1 only-special-months"]);
      expect(result.plan.incomes).toEqual([]);
      expect(result.items.filter(({ list }) => list === "incomes")).toEqual([]);
      expect(restOf(result).moneyIn).toEqual([0]);
      const counted = income({ special_months: "count" }, [[], [], [9000]], config);
      expect(counted.absent).toEqual([]);
      expect(amountOf(counted, "incomes", "inc-1")).toBe(9000);
    });

    it("an income by hand with that id is in the plan, and its stored totals are null", () => {
      const result = baselineOf(
        { wanted: 1, holidayPayMonth: 4, incomes: [incomeRule("inc-1", named("PAYER"))] },
        inMonths(PAYER, [], [], [9000]),
        { manual: { incomes: [manualIncome("inc-1", 3000)] } },
      );
      expect(result.absent).toEqual([]);
      expect(itemOf(result, "incomes", "inc-1").origin).toEqual({ kind: "manual", stored: null });
    });

    it("costs and categories always use the special months", () => {
      const result = baselineOf(
        {
          holidayPayMonth: 3,
          fixedCosts: [costRule("fc-1", named("PAYER"))],
          categories: [categoryRule("cat-1", named("SHOP"))],
        },
        [...inMonths(PAYER, [-300], [-600], [-300]), ...inMonths(SHOP, [-10], [-20], [-30])],
      );
      expect(amountOf(result, "fixedCosts", "fc-1")).toBe(400);
      expect(spentOn(result, "cat-1")).toEqual([10, 20, 30]);
    });
  });
});

describe("PB8 the amount of a fixed cost", () => {
  const cost = (monthly: "average" | "newest", ...months: readonly (readonly number[])[]) =>
    baselineOf(
      { fixedCosts: [costRule("fc-1", named("SHOP"), { monthly })] },
      inMonths(SHOP, ...months),
    );
  const outcome = (r: StoredBaseline) => ({
    amount: amountOf(r, "fixedCosts", "fc-1"),
    totals: storedOf(r, "fixedCosts", "fc-1").totals,
    notes: notesOf(r, "fixedCosts", "fc-1"),
  });

  it.each([
    [[[-100], [-100], [-100]], 100],
    [[[-100], [-100], [-101]], 101],
    [[[-100], [-101], [-101]], 101],
    [[[-1], [], []], 1],
  ])("average of %j is %i: rounded up", (months, expected) => {
    expect(amountOf(cost("average", ...months), "fixedCosts", "fc-1")).toBe(expected);
  });

  it("the plan has the id and label of the rule, and the item its totals", () => {
    const result = cost("average", [-100], [-100, -50], [-110]);
    expect(result.plan.fixedCosts).toEqual([{ id: "fc-1", label: "label fc-1", monthly: 120 }]);
    expect(itemOf(result, "fixedCosts", "fc-1")).toEqual({
      list: "fixedCosts",
      id: "fc-1",
      origin: {
        kind: "records",
        stored: { months: MONTHS, totals: [100, 150, 110], records: 4 },
        monthly: "average",
      },
      notes: [],
    });
  });

  it("newest is the total of the newest counted month, also when that is 0", () => {
    const result = cost("newest", [-100], [-200], [-300, -50]);
    expect(outcome(result)).toEqual({ amount: 350, totals: [350], notes: [] });
    expect(storedOf(result, "fixedCosts", "fc-1")).toMatchObject({
      months: ["2026-04"],
      records: 2,
    });
    const none = cost("newest", [-100], [-200], []);
    expect(outcome(none)).toEqual({ amount: 0, totals: [0], notes: ["none-in-newest-month"] });
  });

  it("money that comes back lowers its month", () => {
    expect(outcome(cost("average", [-500, 200], [-300], [-300]))).toEqual({
      amount: 300,
      totals: [300, 300, 300],
      notes: [],
    });
    expect(outcome(cost("newest", [], [], [-500, 200])).amount).toBe(300);
  });

  it("a month below 0 is raised to 0 before the average, with its note; totals show it as it was", () => {
    expect(outcome(cost("average", [-100, 600], [-300], [-300]))).toEqual({
      amount: 200,
      totals: [-500, 300, 300],
      notes: ["raised-to-zero"],
    });
    expect(outcome(cost("newest", [-300], [-300], [600]))).toEqual({
      amount: 0,
      totals: [-600],
      notes: ["raised-to-zero"],
    });
  });

  it("a month of exactly 0 is not raised, and one of -1 is", () => {
    expect(outcome(cost("average", [-300, 300], [-300], [-300])).notes).toEqual([]);
    expect(outcome(cost("average", [-300, 301], [-300], [-300])).notes).toEqual(["raised-to-zero"]);
  });

  it("newest has no note for an older month below 0, because its amount does not use that month", () => {
    expect(outcome(cost("newest", [600], [600], [-300]))).toEqual({
      amount: 300,
      totals: [300],
      notes: [],
    });
  });

  it("several notes are in the order of the SPEC", () => {
    const result = baselineOf(
      {
        fixedCosts: [costRule("fc-1", named("SHOP"))],
        categories: [categoryRule("cat-1", named("EXAMPLE"))],
      },
      inMonths(SHOP, [600], [-300], []),
    );
    expect(notesOf(result, "fixedCosts", "fc-1")).toEqual([
      "none-in-newest-month",
      "raised-to-zero",
      "fits-several",
    ] satisfies BaselineNote[]);
  });
});

describe("PB8 a category below 0", () => {
  const CONFIG = { categories: [categoryRule("cat-1", named("SHOP"))] };
  const RECORDS = inMonths(SHOP, [600, -100], [-300, 100], [-300]);

  it("the month is raised to 0 with its note, and totals show it as it was", () => {
    const result = baselineOf(CONFIG, RECORDS);
    expect(spentOn(result, "cat-1")).toEqual([0, 200, 300]);
    expect(itemOf(result, "categories", "cat-1")).toEqual({
      list: "categories",
      id: "cat-1",
      origin: {
        kind: "records",
        stored: { months: MONTHS, totals: [-500, 200, 300], records: 5 },
        monthly: "each-month",
      },
      notes: ["raised-to-zero"],
    });
  });

  it("no note when historyMonths cuts off the month below 0; totals still show it", () => {
    const manual = { categories: [manualCategory("cat-own", [1, 2])] };
    const result = baselineOf(CONFIG, RECORDS, { manual });
    expect(spentOn(result, "cat-1")).toEqual([200, 300]);
    expect(storedOf(result, "categories", "cat-1").totals).toEqual([-500, 200, 300]);
    expect(notesOf(result, "categories", "cat-1")).toEqual([]);
  });
});

describe("PB9 categories, unsorted and moneyIn have one amount per counted month", () => {
  it("a month without spending is 0, also for a category without any record", () => {
    const config = {
      categories: [categoryRule("cat-1", named("SHOP")), categoryRule("cat-2", named("CAFE"))],
    };
    const result = baselineOf(config, inMonths(SHOP, [-100, -50], [], [-300]));
    expect(result.plan.categories).toEqual([
      { id: "cat-1", label: "label cat-1", pastMonthly: [150, 0, 300] },
      { id: "cat-2", label: "label cat-2", pastMonthly: [0, 0, 0] },
      { id: "unsorted", label: "Spending without a rule", pastMonthly: [0, 0, 0] },
    ]);
    expect(notesOf(result, "categories", "cat-1")).toEqual([]);
    expect(notesOf(result, "categories", "cat-2")).toEqual(["no-records"]);
    const early = baselineOf(config, inMonths(SHOP, [-100], [], []));
    expect(notesOf(early, "categories", "cat-1")).toEqual(["none-in-newest-month"]);
  });

  it("unsorted is the last category whenever months are counted, with its fixed label and no notes", () => {
    const empty = baselineOf({}, []);
    expect(empty.plan.categories).toEqual([
      { id: "unsorted", label: "Spending without a rule", pastMonthly: [0, 0, 0] },
    ]);
    const unsortedItem = (totals: readonly number[], records: number) => ({
      list: "categories",
      id: "unsorted",
      origin: {
        kind: "records",
        stored: { months: MONTHS, totals, records },
        monthly: "each-month",
      },
      notes: [],
    });
    expect(empty.items).toEqual([unsortedItem([0, 0, 0], 0)]);
    const filled = baselineOf(
      { categories: [categoryRule("cat-1", named("CAFE"))] },
      inMonths(SHOP, [-100, -20], [-30], []),
    );
    expect(filled.plan.categories.map(({ id }) => id)).toEqual(["cat-1", "unsorted"]);
    expect(filled.items.at(-1)).toEqual(unsortedItem([120, 30, 0], 3));
  });

  it("money in without a rule lowers no category: it is in moneyIn, by month", () => {
    const result = baselineOf({}, inMonths(SHOP, [-100, 40], [70, 5], [-300]));
    expect(spentOn(result, "unsorted")).toEqual([100, 0, 300]);
    expect(restOf(result).moneyIn).toEqual([40, 75, 0]);
  });

  it("moneyIn also has the doubtful money in, on top of the money in without a rule", () => {
    const result = baselineOf(
      { loans: [loanOf("loan-001", { payee_account: "SYNTHETIC-LENDER" })] },
      [
        ...inMonths(SHOP, [40], [70], []),
        rec("2026-03-15", 600, { account: "SYNTHETIC-LENDER" }),
        rec("2026-04-15", 800, { account: "SYNTHETIC-LENDER" }),
      ],
      { absent: { "loan-001": "no-balance" } },
    );
    expect(restOf(result).moneyIn).toEqual([40, 670, 800]);
  });
});
