// T170 planner baseline: the synthetic examples E2 and E3 of src/planner-baseline/SPEC.md § Synthetic examples, the
// planner on the result, and § Privacy (acceptance criterion PB12; its imports are checked in
// planner-baseline.imports.test.ts). The input of E2 is in tests/helpers/stored-baseline.ts. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { EMOJI_100, evaluate } from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A2,
  absentIds,
  amountOf,
  build,
  type ChangeE2,
  configE2,
  E2_BORROWER,
  E2_CLUB,
  E2_DEBT,
  inputE2,
  itemOf,
  LOAN_ACCOUNT,
  manualCategory,
  manualCost,
  MONTHS,
  PAY_DAY,
  rec,
  restOf,
  spentOn,
  storedOf,
} from "../../tests/helpers/stored-baseline.js";

const e2 = (change: ChangeE2 = {}) => build(inputE2(change));

const RULES = "planner_baseline";
const FC_LOAN = {
  id: "fc-loan",
  label: "loan",
  match: [{ party_account: LOAN_ACCOUNT }],
};

/** The changes of E3, each applied to E2 alone. */
const E3 = {
  noBalance: { loanAbsent: "no-balance" },
  paidOff: { loanAbsent: "paid-off" },
  secondTransfer: { more: [rec("2026-03-12", 200_000, { accountId: A2 })] },
  doubtfulPay: {
    more: [
      rec(PAY_DAY, -3_100_000, { accountId: A2 }),
      rec(PAY_DAY, -3_100_000, { accountId: A2 }),
    ],
  },
  loanAsCost: {
    loanAbsent: "no-balance",
    config: { [`${RULES}.fixed_costs[1]`]: FC_LOAN },
    more: [rec("2026-04-22", 50_000, { account: LOAN_ACCOUNT })],
  },
  newestRent: { config: { [`${RULES}.fixed_costs[0].monthly`]: "newest" } },
  newestPay: { config: { [`${RULES}.incomes[0].monthly`]: "newest" } },
  rentByHand: { manual: { fixedCosts: [E2_CLUB, manualCost("fc-rent", 1_100_000)] } },
  holidayInApril: { config: { "tax.holiday_pay_month": 4 } },
  shortHistory: { manual: { categories: [manualCategory("cat-own", [100_000, 90_000])] } },
} as const satisfies Record<string, ChangeE2>;

describe("PB12 example E2", () => {
  const result = () => e2();
  const records = (
    monthly: "average" | "each-month",
    totals: readonly number[],
    count: number,
  ) => ({ kind: "records", stored: { months: MONTHS, totals, records: count }, monthly });
  const manual = { kind: "manual", stored: null };

  it("the plan", () => {
    expect(result().plan).toEqual({
      incomes: [{ id: "inc-pay", label: "pay", amount: { kind: "net", monthly: 3_033_333 } }],
      debts: [E2_DEBT.debt],
      fixedCosts: [
        { id: "fc-club", label: "club", monthly: 20_000 },
        { id: "fc-rent", label: "rent", monthly: 1_000_000 },
      ],
      categories: [
        { id: "cat-food", label: "food", pastMonthly: [400_000, 450_000, 450_000] },
        { id: "unsorted", label: "Spending without a rule", pastMonthly: [0, 0, 70_000] },
      ],
      borrowers: [E2_BORROWER],
    });
  });

  it("the items with their origin and notes", () => {
    expect(result().items).toEqual([
      {
        list: "incomes",
        id: "inc-pay",
        origin: records("average", [3_000_000, 3_000_000, 3_100_000], 3),
        notes: [],
      },
      {
        list: "debts",
        id: "loan-001",
        origin: { kind: "loan", balanceDay: "2026-04-30", rate: E2_DEBT.rate },
        notes: [],
      },
      { list: "fixedCosts", id: "fc-club", origin: manual, notes: [] },
      {
        list: "fixedCosts",
        id: "fc-rent",
        origin: records("average", [1_000_000, 2_000_000, 0], 3),
        notes: ["none-in-newest-month"],
      },
      {
        list: "categories",
        id: "cat-food",
        origin: records("each-month", [400_000, 450_000, 450_000], 4),
        notes: [],
      },
      {
        list: "categories",
        id: "unsorted",
        origin: records("each-month", [0, 0, 70_000], 1),
        notes: [],
      },
      { list: "borrowers", id: "b1", origin: manual, notes: [] },
    ]);
  });

  it("the months, the rest, absent and historyMonths", () => {
    const { months, rest, absent, historyMonths } = result();
    expect(months).toEqual({ kind: "counted", months: MONTHS, wanted: 3 });
    expect(rest).toEqual({
      transfers: { records: 1, amount: -200_000, fitsRule: 0 },
      loanPayments: { records: 3, amount: -750_000 },
      moneyIn: [0, 0, 30_000],
      doubtful: [],
    });
    expect(absent).toEqual([]);
    expect(historyMonths).toBe(3);
  });
});

describe("PB12 each change of example E3", () => {
  const NO_PAYMENTS = { records: 0, amount: 0 };

  it("the loan is absent with no-balance: its payments are spending without a rule", () => {
    const result = e2(E3.noBalance);
    expect(absentIds(result.absent)).toEqual(["debts loan-001 no-balance"]);
    expect(spentOn(result, "unsorted")).toEqual([250_000, 250_000, 320_000]);
    expect(restOf(result).loanPayments).toEqual(NO_PAYMENTS);
    expect(restOf(result).doubtful).toEqual([
      { reason: "loan-without-debt", records: 3, amount: -750_000 },
    ]);
  });

  it("the loan is absent with paid-off: its payments and the categories are unchanged", () => {
    const result = e2(E3.paidOff);
    expect(absentIds(result.absent)).toEqual(["debts loan-001 paid-off"]);
    expect(result.plan.debts).toEqual([]);
    expect(result.rest).toEqual(e2().rest);
    expect(result.plan.categories).toEqual(e2().plan.categories);
  });

  it("a second +200000 on acc-002 on the same day: no pair, and the money out is spending", () => {
    const result = e2(E3.secondTransfer);
    expect(spentOn(result, "unsorted")).toEqual([0, 200_000, 70_000]);
    expect(restOf(result).transfers).toEqual({ records: 0, amount: 0, fitsRule: 0 });
    expect(restOf(result).doubtful).toEqual([
      { reason: "ambiguous-transfer", records: 1, amount: -200_000 },
    ]);
  });

  it("acc-002 has -3100000 twice on the day of the pay in April: that pay is doubtful money in", () => {
    const result = e2(E3.doubtfulPay);
    expect(amountOf(result, "incomes", "inc-pay")).toBe(2_000_000);
    expect(storedOf(result, "incomes", "inc-pay")).toEqual({
      months: MONTHS,
      totals: [3_000_000, 3_000_000, 0],
      records: 2,
    });
    expect(itemOf(result, "incomes", "inc-pay").notes).toEqual(["none-in-newest-month"]);
    expect(restOf(result).moneyIn).toEqual([0, 0, 3_130_000]);
    expect(restOf(result).doubtful).toEqual([
      { reason: "ambiguous-transfer", records: 1, amount: 3_100_000 },
    ]);
  });

  it("no balance, a cost rule for the loan's account and a return: the return does not lower the cost", () => {
    const result = e2(E3.loanAsCost);
    expect(absentIds(result.absent)).toEqual(["debts loan-001 no-balance"]);
    expect(amountOf(result, "fixedCosts", "fc-loan")).toBe(250_000);
    expect(storedOf(result, "fixedCosts", "fc-loan")).toEqual({
      months: MONTHS,
      totals: [250_000, 250_000, 250_000],
      records: 3,
    });
    expect(spentOn(result, "unsorted")).toEqual([0, 0, 70_000]);
    expect(restOf(result).moneyIn).toEqual([0, 0, 80_000]);
    expect(restOf(result).loanPayments).toEqual(NO_PAYMENTS);
    expect(restOf(result).doubtful).toEqual([
      { reason: "loan-without-debt", records: 4, amount: -700_000 },
    ]);
  });

  it("fc-rent with monthly newest: only April is used, and the note stays", () => {
    const result = e2(E3.newestRent);
    expect(amountOf(result, "fixedCosts", "fc-rent")).toBe(0);
    expect(storedOf(result, "fixedCosts", "fc-rent")).toEqual({
      months: ["2026-04"],
      totals: [0],
      records: 0,
    });
    expect(itemOf(result, "fixedCosts", "fc-rent").notes).toEqual(["none-in-newest-month"]);
  });

  it("inc-pay with monthly newest is 3100000", () => {
    expect(amountOf(e2(E3.newestPay), "incomes", "inc-pay")).toBe(3_100_000);
  });

  it("a fixed cost by hand fc-rent of 1100000 is in the plan, with the totals of E2 in origin.stored", () => {
    const result = e2(E3.rentByHand);
    expect(result.plan.fixedCosts).toEqual([E2_CLUB, manualCost("fc-rent", 1_100_000)]);
    expect(itemOf(result, "fixedCosts", "fc-rent").origin).toEqual({
      kind: "manual",
      stored: { months: MONTHS, totals: [1_000_000, 2_000_000, 0], records: 3 },
    });
  });

  it("tax.holiday_pay_month 4: April is not used for inc-pay, and the costs are unchanged", () => {
    const result = e2(E3.holidayInApril);
    expect(amountOf(result, "incomes", "inc-pay")).toBe(3_000_000);
    expect(result.plan.fixedCosts).toEqual(e2().plan.fixedCosts);
    expect(result.plan.categories).toEqual(e2().plan.categories);
  });

  it("a category by hand with two months: every category has two", () => {
    const result = e2(E3.shortHistory);
    expect(result.historyMonths).toBe(2);
    expect(spentOn(result, "cat-food")).toEqual([450_000, 450_000]);
    expect(spentOn(result, "unsorted")).toEqual([0, 70_000]);
    expect(spentOn(result, "cat-own")).toEqual([100_000, 90_000]);
  });
});

describe("PB12 the planner accepts the plan", () => {
  it("evaluateScenario accepts the plan of E2 and counts what is in it", () => {
    const { baseline } = evaluate([], { plan: e2().plan });
    expect(baseline.netIncome).toBe(3_033_333);
    expect(baseline.fixedCostsTotal).toBe(1_020_000);
    expect(baseline.debts.map(({ id }) => id)).toEqual(["loan-001"]);
    expect(baseline.budget.categories.map(({ id, pastAverage }) => [id, pastAverage])).toEqual([
      ["cat-food", 433_334],
      ["unsorted", 23_334],
    ]);
  });

  it("also when each rule has an id of 64 characters and a label of 100 UTF-16 code units, the greatest that the config accepts", () => {
    const paths = ["incomes[0]", "fixed_costs[0]", "categories[0]"].map((p) => `${RULES}.${p}`);
    const edits = (id: string, label: string) =>
      Object.fromEntries(
        paths.flatMap(
          (p) =>
            [
              [`${p}.id`, id],
              [`${p}.label`, label],
            ] as const,
        ),
      );
    const id = `a${"-9".repeat(31)}z`;
    expect([id.length, EMOJI_100.length]).toEqual([64, 100]);
    for (const label of ["x".repeat(100), EMOJI_100]) {
      const { plan } = e2({ config: edits(id, label) });
      for (const list of [plan.incomes, plan.fixedCosts, plan.categories])
        expect(list.find((item) => item.id === id)?.label).toBe(label);
      const { baseline } = evaluate([], { plan });
      expect(baseline.incomes.map((income) => income.id)).toEqual([id]);
    }
    // One more is refused by the config, so these are the greatest.
    for (const path of paths) {
      expect(() => configE2({ [`${path}.id`]: `${id}0` }), path).toThrow(/invalid-schema/);
      expect(() => configE2({ [`${path}.label`]: "x".repeat(101) }), path).toThrow(
        /invalid-schema/,
      );
    }
  });
});

describe("§ Privacy: no result holds a record's id, description or field, or a value of a rule", () => {
  it("in E2 and in every change of E3", () => {
    const changes: readonly ChangeE2[] = [{}, ...Object.values(E3)];
    expect(changes).toHaveLength(11);
    for (const change of changes) {
      const input = inputE2(change);
      const text = JSON.stringify(build(input), (_key, value: unknown) =>
        typeof value === "bigint" ? value.toString() : value,
      );
      const records = input.accounts.flatMap((a) => a.records);
      const held = records.flatMap(({ id, description, rawRef, lastSeen, fields }) => [
        ...[id, description, rawRef, lastSeen],
        ...Object.values(fields).filter((v) => v !== null),
      ]);
      const rules = input.config.planner_baseline;
      const values = [
        ...(rules?.incomes ?? []),
        ...(rules?.fixed_costs ?? []),
        ...(rules?.categories ?? []),
      ].flatMap(({ match }) => match.flatMap((matcher) => Object.values(matcher)));
      expect(held.length).toBeGreaterThan(0);
      expect(values.length).toBeGreaterThan(0);
      for (const secret of [...held, ...values]) expect(text).not.toContain(secret);
    }
  });
});
