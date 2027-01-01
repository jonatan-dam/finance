// T170 planner baseline: putting the parts together, the errors and the wrong use (src/planner-baseline/SPEC.md
// § Putting the parts together, § Errors and wrong use; acceptance criteria PB10 and PB11). Every value is synthetic.
// The counted months are February to April 2026 unless a test says so.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { errorOf, tryEvaluate } from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A1,
  A2,
  absentIds,
  amountOf,
  baselineOf,
  build,
  buildError,
  categoryRule,
  configOf,
  type ConfigOver,
  costRule,
  debtOf,
  FIRST,
  incomeRule,
  inputOf,
  itemOf,
  loanDebt,
  loanOf,
  m,
  manualCategory,
  manualCost,
  manualIncome,
  MONTHS,
  named,
  OFF,
  pct,
  rec,
  type RecordOver,
  restOf,
  spentOn,
  storedOf,
  type TestRecord,
  tryBuild,
} from "../../tests/helpers/stored-baseline.js";
import type { BaselineInput, LoanDebts, StoredBaseline } from "./index.js";

const ids = (items: readonly { readonly id: string }[]) => items.map(({ id }) => id);
const itemIds = (r: StoredBaseline) => r.items.map(({ list, id }) => `${list} ${id}`);

describe("PB10 an item by hand replaces the stored one with its id in the same list", () => {
  const CONFIG: ConfigOver = {
    incomes: ["inc-a", "inc-b", "inc-c"].map((id) => incomeRule(id, named(id))),
    fixedCosts: ["fc-a", "fc-b"].map((id) => costRule(id, named(id))),
    categories: ["cat-a", "cat-b"].map((id) => categoryRule(id, named(id))),
  };
  const RECORDS = [
    rec("2026-02-10", 300, { name: "inc-b" }),
    rec("2026-03-10", 600, { name: "inc-b" }),
    rec("2026-02-10", -90, { name: "fc-a" }),
    rec("2026-04-10", -40, { name: "cat-b" }),
    rec("2026-04-11", -2, { name: "cat-b" }),
  ];

  it("the items by hand come first and unchanged, then the stored ones in config order, and unsorted last", () => {
    const gross = {
      id: "inc-b",
      label: "by hand",
      amount: {
        kind: "gross",
        monthly: m(5_000),
        card: { method: "percent", percent: pct("30") },
      },
    } as const;
    const manual = {
      incomes: [manualIncome("inc-own", 1), gross],
      fixedCosts: [manualCost("fc-own", 2), manualCost("fc-a", 3)],
      categories: [manualCategory("cat-b", [7, 8, 9]), manualCategory("cat-own", [4, 5, 6])],
    };
    const result = baselineOf(CONFIG, RECORDS, { manual });
    expect(ids(result.plan.incomes)).toEqual(["inc-own", "inc-b", "inc-a", "inc-c"]);
    expect(result.plan.incomes.slice(0, 2)).toEqual(manual.incomes);
    expect(ids(result.plan.fixedCosts)).toEqual(["fc-own", "fc-a", "fc-b"]);
    expect(result.plan.fixedCosts.slice(0, 2)).toEqual(manual.fixedCosts);
    expect(ids(result.plan.categories)).toEqual(["cat-b", "cat-own", "cat-a", "unsorted"]);
    expect(result.plan.categories.slice(0, 2)).toEqual(manual.categories);
    expect(result.absent).toEqual([]);
  });

  it("the rule still takes its records: origin.stored shows them, and they are nowhere else", () => {
    const manual = {
      incomes: [manualIncome("inc-b", 1)],
      fixedCosts: [manualCost("fc-a", 3)],
      categories: [manualCategory("cat-b", [7, 8, 9])],
    };
    const result = baselineOf(CONFIG, RECORDS, { manual });
    const manualItem = (list: string, id: string, totals: readonly number[], records: number) => ({
      list,
      id,
      origin: { kind: "manual", stored: { months: MONTHS, totals, records } },
      notes: [],
    });
    expect(itemOf(result, "incomes", "inc-b")).toEqual(
      manualItem("incomes", "inc-b", [300, 600, 0], 2),
    );
    expect(itemOf(result, "fixedCosts", "fc-a")).toEqual(
      manualItem("fixedCosts", "fc-a", [90, 0, 0], 1),
    );
    expect(itemOf(result, "categories", "cat-b")).toEqual(
      manualItem("categories", "cat-b", [0, 0, 42], 2),
    );
    expect(spentOn(result, "unsorted")).toEqual([0, 0, 0]);
    expect(restOf(result).moneyIn).toEqual([0, 0, 0]);
  });

  it("stored covers the months that the rule uses: one for newest, and not the special months", () => {
    const config: ConfigOver = {
      holidayPayMonth: 4,
      incomes: [incomeRule("inc-b", named("inc-b"))],
      fixedCosts: [costRule("fc-a", named("fc-a"), { monthly: "newest" })],
    };
    const manual = {
      incomes: [manualIncome("inc-b", 1)],
      fixedCosts: [manualCost("fc-a", 3)],
    };
    const result = baselineOf(config, RECORDS, { manual });
    expect(storedOf(result, "incomes", "inc-b")).toEqual({
      months: ["2026-02", "2026-03"],
      totals: [300, 600],
      records: 2,
    });
    expect(storedOf(result, "fixedCosts", "fc-a")).toEqual({
      months: ["2026-04"],
      totals: [0],
      records: 0,
    });
  });

  it("an id of no rule in that list has stored null, and replaces nothing in another list", () => {
    const manual = {
      incomes: [manualIncome("fc-a", 1)],
      fixedCosts: [manualCost("cat-b", 2)],
      categories: [manualCategory("inc-b", [7, 8, 9])],
    };
    const result = baselineOf(CONFIG, RECORDS, { manual });
    for (const [list, id] of [
      ["incomes", "fc-a"],
      ["fixedCosts", "cat-b"],
      ["categories", "inc-b"],
    ] as const)
      expect(itemOf(result, list, id).origin).toEqual({ kind: "manual", stored: null });
    expect(amountOf(result, "incomes", "inc-b")).toBe(300);
    expect(amountOf(result, "fixedCosts", "fc-a")).toBe(30);
    expect(spentOn(result, "cat-b")).toEqual([0, 0, 42]);
  });

  it("the same id twice by hand is left for the planner, which reports it", () => {
    const manual = { fixedCosts: [manualCost("fc-own", 1), manualCost("fc-own", 2)] };
    const result = baselineOf({}, [], { manual });
    expect(result.plan.fixedCosts).toEqual(manual.fixedCosts);
    expect(result.items).toHaveLength(3);
    expect(errorOf(tryEvaluate([], { plan: result.plan }))).toEqual({
      kind: "duplicate-id",
      collection: "fixedCosts",
      id: "fc-own",
    });
  });
});

describe("PB10 debts, and the order of items and absent", () => {
  const LOANS = ["loan-1", "loan-2", "loan-3", "loan-4"].map((id) =>
    loanOf(id, { payee_account: `SYNTHETIC-${id}` }),
  );
  const paid = (id: string, amount: number) =>
    rec("2026-03-15", amount, { account: `SYNTHETIC-${id}` });

  it("debts by hand come first; one with a loan's id replaces its debt or its reason", () => {
    const manual = {
      debts: [
        debtOf("debt-own"),
        debtOf("loan-3", { label: "by hand", balance: m(5) }),
        debtOf("loan-2", { label: "by hand", balance: m(6) }),
      ],
    };
    const result = baselineOf({ loans: LOANS }, [], {
      manual,
      absent: { "loan-2": "no-balance", "loan-4": "no-rate" },
    });
    expect(result.plan.debts).toEqual([...manual.debts, loanDebt("loan-1").debt]);
    expect(absentIds(result.absent)).toEqual(["debts loan-4 no-rate"]);
    for (const id of ["debt-own", "loan-3", "loan-2"])
      expect(itemOf(result, "debts", id)).toEqual({
        list: "debts",
        id,
        origin: { kind: "manual", stored: null },
        notes: [],
      });
    expect(itemOf(result, "debts", "loan-1")).toEqual({
      list: "debts",
      id: "loan-1",
      origin: {
        kind: "loan",
        balanceDay: "2026-04-30",
        rate: { source: "config", annualRate: pct("6") },
      },
      notes: [],
    });
  });

  it("the payments of a loan with a debt by hand are left out; those of another loan without a debt are not", () => {
    const result = baselineOf({ loans: LOANS }, [paid("loan-2", -500), paid("loan-4", -70)], {
      manual: { debts: [debtOf("loan-2")] },
      absent: { "loan-2": "no-balance", "loan-4": "no-balance" },
    });
    expect(restOf(result).loanPayments).toEqual({ records: 1, amount: -500 });
    expect(restOf(result).doubtful).toEqual([
      { reason: "loan-without-debt", records: 1, amount: -70 },
    ]);
    expect(spentOn(result, "unsorted")).toEqual([0, 70, 0]);
  });

  it("items follow the lists of the plan: incomes, debts, fixed costs, categories, borrowers", () => {
    const result = baselineOf(
      {
        loans: LOANS.slice(0, 1),
        incomes: [incomeRule("inc-a", named("A"))],
        fixedCosts: [costRule("fc-a", named("B"))],
        categories: [categoryRule("cat-a", named("C"))],
      },
      [],
      {
        manual: {
          incomes: [manualIncome("inc-own", 1)],
          debts: [debtOf("debt-own")],
          fixedCosts: [manualCost("fc-own", 1)],
          categories: [manualCategory("cat-own", [1, 2, 3])],
          borrowers: [{ id: "b1", grossYearlyIncome: m(1), otherDebt: m(0) }],
        },
      },
    );
    expect(itemIds(result)).toEqual([
      ...["incomes inc-own", "incomes inc-a", "debts debt-own", "debts loan-1"],
      ...["fixedCosts fc-own", "fixedCosts fc-a", "categories cat-own", "categories cat-a"],
      ...["categories unsorted", "borrowers b1"],
    ]);
    expect(itemOf(result, "borrowers", "b1")).toEqual({
      list: "borrowers",
      id: "b1",
      origin: { kind: "manual", stored: null },
      notes: [],
    });
  });

  it("absent has the debts first, then the incomes, each in config order", () => {
    const result = baselineOf(
      {
        wanted: 1,
        holidayPayMonth: 4,
        loans: LOANS,
        incomes: [
          incomeRule("inc-z", named("A")),
          incomeRule("inc-m", named("B"), { special_months: "count" }),
          incomeRule("inc-a", named("C")),
        ],
      },
      [],
      { absent: { "loan-4": "term-ended", "loan-1": "paid-off", "loan-3": "no-schedule" } },
    );
    expect(absentIds(result.absent)).toEqual([
      "debts loan-1 paid-off",
      "debts loan-3 no-schedule",
      "debts loan-4 term-ended",
      "incomes inc-z only-special-months",
      "incomes inc-a only-special-months",
    ]);
  });
});

describe("PB11 every category has historyMonths months", () => {
  const CONFIG = { categories: [categoryRule("cat-1", named("SHOP"))] };
  const RECORDS = [
    rec("2026-02-10", -100, { name: "SHOP" }),
    rec("2026-03-10", -200, { name: "SHOP" }),
    rec("2026-04-10", -300, { name: "SHOP" }),
    rec("2026-02-10", -7),
  ];
  const withHistory = (...histories: readonly (readonly number[])[]) => {
    const categories = histories.map((h, i) => manualCategory(`cat-own-${String(i)}`, h));
    const { historyMonths, plan, ...rest } = baselineOf(CONFIG, RECORDS, {
      manual: { categories },
    });
    return { historyMonths, months: plan.categories.map((c) => c.pastMonthly), rest };
  };

  it("without a category by hand it is the number of counted months", () => {
    expect(withHistory()).toMatchObject({
      historyMonths: 3,
      months: [
        [100, 200, 300],
        [7, 0, 0],
      ],
    });
  });

  it("a shorter history by hand cuts the stored ones to their newest months", () => {
    const { historyMonths, months, rest } = withHistory([10, 20]);
    expect(historyMonths).toBe(2);
    expect(months).toEqual([
      [10, 20],
      [200, 300],
      [0, 0],
    ]);
    // The totals keep all counted months, also for unsorted.
    const totals = rest.items.map(({ origin }) => origin.kind === "records" && origin.stored);
    expect(totals).toEqual([
      false,
      { months: MONTHS, totals: [100, 200, 300], records: 3 },
      { months: MONTHS, totals: [7, 0, 0], records: 1 },
    ]);
  });

  it("a longer history by hand is cut to its newest months", () => {
    expect(withHistory([1, 2, 3, 4, 5])).toMatchObject({
      historyMonths: 3,
      months: [
        [3, 4, 5],
        [100, 200, 300],
        [7, 0, 0],
      ],
    });
  });

  it("with several histories by hand the shortest decides, down to one month", () => {
    expect(withHistory([1, 2, 3, 4], [9], [5, 6])).toMatchObject({
      historyMonths: 1,
      months: [[4], [9], [6], [300], [0]],
    });
  });
});

describe("PB11 the error reserved-id", () => {
  const RESERVED = { categories: [manualCategory("unsorted", [1])] };
  const inputWith = (over: Parameters<typeof inputOf>[1]) =>
    inputOf(configOf(), { records: [FIRST], ...over });

  it("a category by hand with the id unsorted, also when no months are counted", () => {
    expect(buildError(inputWith({ manual: RESERVED }))).toEqual({ kind: "reserved-id" });
    expect(buildError(inputWith({ manual: RESERVED, importedTo: null }))).toEqual({
      kind: "reserved-id",
    });
  });

  it("it comes before manual-history-empty", () => {
    const manual = { categories: [manualCategory("cat-own", []), manualCategory("unsorted", [])] };
    expect(buildError(inputWith({ manual }))).toEqual({ kind: "reserved-id" });
  });

  it("the id is free in the other lists", () => {
    const manual = { fixedCosts: [manualCost("unsorted", 5)] };
    expect(ids(build(inputWith({ manual })).plan.fixedCosts)).toEqual(["unsorted"]);
  });
});

describe("PB11 the error manual-history-empty", () => {
  const manual = {
    categories: [
      manualCategory("cat-a", [1]),
      manualCategory("cat-b", []),
      manualCategory("cat-c", []),
    ],
  };

  it("names the first category by hand without a month", () => {
    expect(buildError(inputOf(configOf(), { records: [FIRST], manual }))).toEqual({
      kind: "manual-history-empty",
      id: "cat-b",
    });
  });

  it("is no error when no months are counted", () => {
    const result = build(inputOf(configOf(), { records: [], manual }));
    expect(result.plan.categories).toEqual(manual.categories);
  });
});

describe("PB11 the error amount-out-of-range", () => {
  const MAX = Number.MAX_SAFE_INTEGER;
  const OUT_OF_RANGE = { kind: "amount-out-of-range" };
  const CONFIG: ConfigOver = {
    loans: [loanOf("loan-1", { payee_account: "SYNTHETIC-1" })],
    incomes: [incomeRule("inc-1", named("PAYER"))],
    fixedCosts: [costRule("fc-1", named("RENT"))],
    categories: [categoryRule("cat-1", named("SHOP"))],
  };
  const inputWith = (
    records: readonly TestRecord[],
    over: Parameters<typeof inputOf>[1] = {},
    config: ConfigOver = CONFIG,
  ) => inputOf(configOf(config), { ...over, records: [FIRST, ...records] });
  const LOAN = { account: "SYNTHETIC-1" };

  it.each<[string, number, RecordOver]>([
    ["an income", 1, { name: "PAYER" }],
    ["a fixed cost", -1, { name: "RENT" }],
    ["a category", -1, { name: "SHOP" }],
    ["unsorted", -1, {}],
    ["moneyIn", 1, {}],
  ])(
    "%s: the total of a month can be the greatest safe integer, and not 1 øre more",
    (_where, sign, over) => {
      const at = [rec("2026-03-10", sign * (MAX - 1), over), rec("2026-03-11", sign, over)];
      expect(tryBuild(inputWith(at)).ok).toBe(true);
      expect(buildError(inputWith([...at, rec("2026-03-12", sign, over)]))).toEqual(OUT_OF_RANGE);
    },
  );

  it("loanPayments, transfers and doubtful: their sum over all months", () => {
    const atLimit = (over: RecordOver) => [
      rec("2026-02-10", 1 - MAX, over),
      rec("2026-03-10", -1, over),
    ];
    const other = [
      rec("2026-02-10", MAX - 1, { accountId: OFF }),
      rec("2026-03-10", 1, { accountId: OFF }),
    ];
    const absent = { "loan-1": "no-balance" } as const;
    const cases = [
      ["loanPayments", atLimit(LOAN), [rec("2026-04-10", -1, LOAN)], {}],
      [
        "transfers",
        [...atLimit({}), ...other],
        [rec("2026-04-10", -1), rec("2026-04-10", 1, { accountId: OFF })],
        {},
      ],
      ["doubtful", atLimit(LOAN), [rec("2026-04-10", -1, LOAN)], { absent }],
    ] as const;
    for (const [where, records, more, over] of cases) {
      expect(tryBuild(inputWith(records, over)).ok, where).toBe(true);
      expect(tryBuild(inputWith([...records, ...more], over)), where).toEqual({
        ok: false,
        error: OUT_OF_RANGE,
      });
    }
  });

  it("a partial sum outside the range is no error: within a month, over the months, or in rest", () => {
    const back = (over: RecordOver) => [
      rec("2026-03-10", -MAX, over),
      rec("2026-03-11", -MAX, over),
      rec("2026-03-12", MAX, over),
    ];
    const cost = build(inputWith(back({ name: "RENT" })));
    expect(storedOf(cost, "fixedCosts", "fc-1").totals).toEqual([0, MAX, 0]);
    expect(restOf(build(inputWith(back(LOAN)))).loanPayments).toEqual({ records: 3, amount: -MAX });
    // The sum of three months is outside the range; their average is not.
    const everyMonth = (amount: number, name: string) =>
      MONTHS.map((month) => rec(`${month}-10`, amount, { name }));
    const averages = build(inputWith([...everyMonth(MAX, "PAYER"), ...everyMonth(-MAX, "RENT")]));
    expect(amountOf(averages, "incomes", "inc-1")).toBe(MAX);
    expect(amountOf(averages, "fixedCosts", "fc-1")).toBe(MAX);
  });

  it("a month that newest does not use is in no sum of the result", () => {
    const config = {
      ...CONFIG,
      fixedCosts: [costRule("fc-1", named("RENT"), { monthly: "newest" })],
    };
    const records = [
      rec("2026-02-10", -MAX, { name: "RENT" }),
      rec("2026-02-11", -MAX, { name: "RENT" }),
      rec("2026-04-10", -5, { name: "RENT" }),
    ];
    const result = build(inputWith(records, {}, config));
    expect(amountOf(result, "fixedCosts", "fc-1")).toBe(5);
  });

  it("the errors of the entries by hand come first", () => {
    const records = [rec("2026-03-10", -MAX), rec("2026-03-11", -MAX)];
    const reserved = { categories: [manualCategory("unsorted", [1])] };
    expect(buildError(inputWith(records, { manual: reserved }))).toEqual({ kind: "reserved-id" });
    const empty = { categories: [manualCategory("cat-own", [])] };
    expect(buildError(inputWith(records, { manual: empty }))).toEqual({
      kind: "manual-history-empty",
      id: "cat-own",
    });
  });
});

describe("PB11 wrong use throws TypeError with a message that names only the argument", () => {
  const LOANS = ["loan-1", "loan-2", "loan-3"].map((id) =>
    loanOf(id, { payee_account: `SYNTHETIC-${id}` }),
  );
  const INPUT = inputOf(configOf({ loans: LOANS }), {
    records: [FIRST],
    absent: { "loan-2": "no-rate" },
  });

  /** The message of the TypeError; it names `argument` and holds none of `values`. */
  function expectTypeError(
    input: BaselineInput,
    argument: "today" | "config" | "accounts" | "debts",
    values: readonly string[],
  ): void {
    let thrown: unknown = null;
    try {
      tryBuild(input);
    } catch (error) {
      thrown = error;
    }
    if (!(thrown instanceof TypeError)) expect.fail(`no TypeError, but ${String(thrown)}`);
    expect(thrown.message).toContain(argument);
    for (const value of values) expect(thrown.message).not.toContain(value);
  }

  it("the input that the cases change is accepted, also on a leap day", () => {
    expect(tryBuild(INPUT).ok).toBe(true);
    expect(tryBuild({ ...INPUT, today: "2028-02-29" }).ok).toBe(true);
  });

  it.each([
    "2026-02-29",
    "2026-04-31",
    "2026-13-01",
    "2026-00-10",
    "2026-05-00",
    "2026-5-10",
    "10.05.2026",
    "2026-05-10T00:00:00Z",
    " 2026-05-10",
    "2026-05-10\n",
  ])("today %j is not a valid calendar date", (today) => {
    expectTypeError({ ...INPUT, today }, "today", [today]);
  });

  it("an empty today is not a valid calendar date", () => {
    expectTypeError({ ...INPUT, today: "" }, "today", []);
  });

  it.each(["planner_baseline", "planner", "reconcile"] as const)(
    "config without the section %s",
    (section) => {
      const { [section]: _left, ...config } = INPUT.config;
      expect(_left).toBeDefined();
      expectTypeError({ ...INPUT, config }, "config", ["2026-01-01", "acc-", "loan-"]);
    },
  );

  const [first, second, off] = INPUT.accounts;
  if (first === undefined || second === undefined || off === undefined)
    throw new Error("the input has three accounts");
  it.each<[string, BaselineInput["accounts"]]>([
    ["none", []],
    ["one missing at the end", [first, second]],
    ["one missing at the start", [second, off]],
    ["another order", [second, first, off]],
    ["one twice", [first, second, off, off]],
    ["one twice in place of another", [first, first, off]],
    ["one that is not configured", [first, second, { ...off, accountId: "acc-other" }]],
  ])("accounts that are not the configured ones in config order: %s", (_case, accounts) => {
    expectTypeError({ ...INPUT, accounts }, "accounts", [A1, A2, OFF, "acc-other"]);
  });

  const absent = (loanId: string) => ({ loanId, reason: "no-rate" }) as const;
  it.each<[string, LoanDebts]>([
    ["a loan in neither list", { debts: [loanDebt("loan-1")], absent: [absent("loan-2")] }],
    [
      "a loan in both lists",
      {
        debts: [loanDebt("loan-1"), loanDebt("loan-2"), loanDebt("loan-3")],
        absent: [absent("loan-2")],
      },
    ],
    [
      "a loan in both lists in place of another",
      { debts: [loanDebt("loan-1"), loanDebt("loan-2")], absent: [absent("loan-2")] },
    ],
    [
      "a loan twice in one list",
      {
        debts: [loanDebt("loan-1"), loanDebt("loan-1"), loanDebt("loan-3")],
        absent: [absent("loan-2")],
      },
    ],
    [
      "the debts in another order",
      { debts: [loanDebt("loan-3"), loanDebt("loan-1")], absent: [absent("loan-2")] },
    ],
    [
      "the absent loans in another order",
      { debts: [loanDebt("loan-1")], absent: [absent("loan-3"), absent("loan-2")] },
    ],
    [
      "a loan that is not configured",
      {
        debts: [loanDebt("loan-1"), loanDebt("loan-3"), loanDebt("loan-9")],
        absent: [absent("loan-2")],
      },
    ],
    [
      "an absent loan that is not configured",
      { debts: [loanDebt("loan-1"), loanDebt("loan-3")], absent: [absent("loan-9")] },
    ],
  ])("debts: %s", (_case, debts) => {
    expectTypeError({ ...INPUT, debts }, "debts", ["loan-1", "loan-2", "loan-3", "loan-9"]);
  });

  it("what matchTransfers and findLoanPayments throw propagates", () => {
    const transferDays = inputOf(configOf({ transferDays: -1 }), { records: [FIRST] });
    expect(() => tryBuild(transferDays)).toThrow(RangeError);
    // Both functions refuse two records with one id: the one with a TypeError, the other with a RangeError.
    const twice = inputOf(configOf(), { records: [FIRST, FIRST] });
    let thrown: unknown = null;
    try {
      tryBuild(twice);
    } catch (error) {
      thrown = error;
    }
    expect(thrown instanceof TypeError || thrown instanceof RangeError).toBe(true);
  });
});
