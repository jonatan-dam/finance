// T170 planner baseline: the one place of each record (src/planner-baseline/SPEC.md § Which item a record belongs to;
// acceptance criteria PB4, PB5 and PB6). Every value is synthetic. The counted months are February to April 2026.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A2,
  baselineOf,
  categoryRule,
  type ConfigOver,
  costRule,
  debtOf,
  incomeRule,
  itemOf,
  loanOf,
  named,
  OFF,
  rec,
  restOf,
  spentOn,
  storedOf,
} from "../../tests/helpers/stored-baseline.js";
import type { NoDebtReason, StoredBaseline } from "./index.js";

const SHOP = { name: "EXAMPLE SHOP" };
const LENDER = { account: "SYNTHETIC-LENDER" };
const NOTHING = { records: 0, amount: 0 };

const records = (r: StoredBaseline, list: "incomes" | "fixedCosts" | "categories", id: string) =>
  storedOf(r, list, id).records;

describe("PB4 a record that fits several rules", () => {
  const ALL: ConfigOver = {
    incomes: [incomeRule("inc-1", named("SHOP")), incomeRule("inc-2", named("EXAMPLE"))],
    fixedCosts: [costRule("fc-1", named("SHOP")), costRule("fc-2", named("EXAMPLE"))],
    categories: [categoryRule("cat-1", named("SHOP")), categoryRule("cat-2", named("EXAMPLE"))],
  };
  /** Ids of the items that got a record, and of those with the note `fits-several`. */
  const taken = (r: StoredBaseline) => ({
    by: r.items.flatMap(({ id, origin }) =>
      origin.kind === "records" && origin.stored.records > 0 ? [id] : [],
    ),
    several: r.items.filter(({ notes }) => notes.includes("fits-several")).map(({ id }) => id),
  });
  const reversed = (config: ConfigOver): ConfigOver => ({
    incomes: [...(config.incomes ?? [])].reverse(),
    fixedCosts: [...(config.fixedCosts ?? [])].reverse(),
    categories: [...(config.categories ?? [])].reverse(),
  });
  const IN = [rec("2026-04-10", 500, SHOP)];
  const OUT = [rec("2026-04-10", -500, SHOP)];

  it("money in: an income comes before a fixed cost, and that before a category", () => {
    expect(taken(baselineOf(ALL, IN))).toEqual({ by: ["inc-1"], several: ["inc-1"] });
    const noIncome = { ...ALL, incomes: [] };
    expect(taken(baselineOf(noIncome, IN))).toEqual({ by: ["fc-1"], several: ["fc-1"] });
    const onlyCategories = { categories: ALL.categories ?? [] };
    expect(taken(baselineOf(onlyCategories, IN))).toEqual({ by: ["cat-1"], several: ["cat-1"] });
  });

  it("money out: a fixed cost comes before a category, and an income rule never takes it", () => {
    const result = baselineOf(ALL, OUT);
    expect(taken(result)).toEqual({ by: ["fc-1"], several: ["fc-1"] });
    expect(storedOf(result, "incomes", "inc-1").totals).toEqual([0, 0, 0]);
    expect(itemOf(result, "incomes", "inc-1").notes).toEqual(["no-records"]);
  });

  it("within a list the rule that comes first in the config takes it", () => {
    const back = reversed(ALL);
    expect(taken(baselineOf(back, IN)).by).toEqual(["inc-2"]);
    expect(taken(baselineOf(back, OUT)).by).toEqual(["fc-2"]);
    expect(taken(baselineOf({ categories: back.categories ?? [] }, OUT)).by).toEqual(["cat-2"]);
  });

  it("no fits-several when only one rule would have taken it: an income rule does not take money out", () => {
    const config = {
      incomes: [incomeRule("inc-1", named("SHOP"))],
      categories: [categoryRule("cat-1", named("SHOP"))],
    };
    expect(taken(baselineOf(config, OUT))).toEqual({ by: ["cat-1"], several: [] });
    expect(taken(baselineOf(config, IN))).toEqual({ by: ["inc-1"], several: ["inc-1"] });
  });

  it("one record that fits several is enough for the note, and two matchers of one rule are not several", () => {
    const wide = categoryRule("cat-2", [named("SHOP"), named("EXAMPLE")]);
    const config = { categories: [categoryRule("cat-1", named("CAFE")), wide] };
    expect(taken(baselineOf(config, OUT))).toEqual({ by: ["cat-2"], several: [] });
    const both = [...OUT, rec("2026-02-10", -700, { name: "EXAMPLE CAFE" })];
    expect(taken(baselineOf(config, both))).toEqual({ by: ["cat-1", "cat-2"], several: ["cat-1"] });
  });
});

describe("PB4 records that are in no amount", () => {
  const CONFIG: ConfigOver = {
    incomes: [incomeRule("inc-1", named("EMPLOYER"))],
    categories: [categoryRule("cat-1", named("SHOP"))],
  };
  const COUNTED = [
    rec("2026-02-01", 9000, { name: "EMPLOYER", id: "in" }),
    rec("2026-04-30", -800, { ...SHOP, id: "out" }),
  ];

  it.each([
    ["a pending record", "2026-03-10", { status: "pending" }],
    ["a vanished record", "2026-03-10", { status: "vanished" }],
    ["a record of an off-budget account", "2026-03-10", { accountId: OFF }],
    ["a record of the month before", "2026-01-31", {}],
    ["a record of the month after", "2026-05-01", {}],
  ] as const)("%s changes nothing", (_case, day, over) => {
    const more = [
      rec(day, 500, { name: "EMPLOYER", ...over, id: "x1" }),
      rec(day, -300, { ...SHOP, ...over, id: "x2" }),
      rec(day, -200, { ...over, id: "x3" }),
    ];
    const without = baselineOf(CONFIG, COUNTED);
    expect(storedOf(without, "incomes", "inc-1").totals).toEqual([9000, 0, 0]);
    expect(spentOn(without, "cat-1")).toEqual([0, 0, 800]);
    expect(baselineOf(CONFIG, [...COUNTED, ...more])).toEqual(without);
  });

  it("a record of 0 øre belongs to no place and is not counted as a record", () => {
    const zero = [
      rec("2026-03-10", 0, { name: "EMPLOYER", id: "x1" }),
      rec("2026-03-10", 0, { ...SHOP, id: "x2" }),
    ];
    expect(baselineOf(CONFIG, [...COUNTED, ...zero])).toEqual(baselineOf(CONFIG, COUNTED));
  });
});

describe("PB5 transfers", () => {
  it("both sides of a pair between two counted accounts are left out and counted", () => {
    const result = baselineOf({}, [
      rec("2026-03-10", -5000),
      rec("2026-03-11", 5000, { accountId: A2 }),
      rec("2026-03-12", -300),
    ]);
    expect(restOf(result).transfers).toEqual({ records: 2, amount: 0, fitsRule: 0 });
    expect(spentOn(result, "unsorted")).toEqual([0, 300, 0]);
    expect(restOf(result).moneyIn).toEqual([0, 0, 0]);
    expect(restOf(result).doubtful).toEqual([]);
  });

  it("with an off-budget account only the side of the counted account is counted", () => {
    const result = baselineOf({}, [
      rec("2026-03-10", -5000),
      rec("2026-03-10", 5000, { accountId: OFF }),
      rec("2026-04-10", 700),
      rec("2026-04-10", -700, { accountId: OFF }),
    ]);
    expect(restOf(result).transfers).toEqual({ records: 2, amount: -4300, fitsRule: 0 });
    expect(spentOn(result, "unsorted")).toEqual([0, 0, 0]);
    expect(restOf(result).moneyIn).toEqual([0, 0, 0]);
  });

  it("with its other side in a month that does not count, only the counted side is counted", () => {
    const result = baselineOf({}, [
      rec("2026-01-31", -5000),
      rec("2026-02-01", 5000, { accountId: A2 }),
      rec("2026-04-30", -700),
      rec("2026-05-01", 700, { accountId: A2 }),
    ]);
    expect(restOf(result).transfers).toEqual({ records: 2, amount: 4300, fitsRule: 0 });
    expect(spentOn(result, "unsorted")).toEqual([0, 0, 0]);
    expect(restOf(result).moneyIn).toEqual([0, 0, 0]);
  });

  it("the greatest distance is reconcile.transfer_match_days", () => {
    const apart = (days: number, transferDays: number) =>
      restOf(
        baselineOf({ transferDays }, [
          rec("2026-03-10", -5000),
          rec(`2026-03-${String(10 + days)}`, 5000, { accountId: A2 }),
        ]),
      ).transfers.records;
    expect([apart(3, 3), apart(4, 3), apart(4, 4), apart(0, 0), apart(1, 0)]).toEqual([
      2, 0, 2, 2, 0,
    ]);
  });

  it("fitsRule counts the sides that a rule would have taken, and the rule gets nothing", () => {
    const config = {
      incomes: [incomeRule("inc-1", named("OWN"))],
      fixedCosts: [costRule("fc-1", { description_contains: "FIXED" })],
      categories: [categoryRule("cat-1", { description_contains: "SAVED" })],
    };
    const pair = (day: string, amount: number, from: object, to: object) => [
      rec(day, -amount, from),
      rec(day, amount, { accountId: A2, ...to }),
    ];
    const result = baselineOf(config, [
      // The income rule fits both sides, and takes money in only: 1.
      ...pair("2026-02-10", 1000, { name: "OWN" }, { name: "OWN" }),
      // A fixed cost for money out, a category for money in: 2.
      ...pair("2026-03-10", 2000, { description: "FIXED" }, { description: "SAVED" }),
      // No rule: 0.
      ...pair("2026-04-10", 3000, {}, {}),
    ]);
    expect(restOf(result).transfers).toEqual({ records: 6, amount: 0, fitsRule: 3 });
    expect(records(result, "incomes", "inc-1")).toBe(0);
    expect(records(result, "fixedCosts", "fc-1")).toBe(0);
    expect(records(result, "categories", "cat-1")).toBe(0);
  });
});

describe("PB5 sure payments on a loan", () => {
  const LOAN = loanOf("loan-001", { payee_account: "SYNTHETIC-LENDER" });
  /** Two payments and a return, with rules that fit all of them. */
  const CONFIG: ConfigOver = {
    loans: [LOAN],
    incomes: [incomeRule("inc-1", { party_account: "SYNTHETIC-LENDER" })],
    fixedCosts: [costRule("fc-1", { party_account: "SYNTHETIC-LENDER" })],
  };
  const PAID = [
    rec("2026-02-15", -2500, LENDER),
    rec("2026-03-15", -2500, LENDER),
    rec("2026-03-20", 400, LENDER),
  ];
  const expectLeftOut = (result: StoredBaseline) => {
    expect(restOf(result).loanPayments).toEqual({ records: 3, amount: -4600 });
    expect(records(result, "incomes", "inc-1")).toBe(0);
    expect(records(result, "fixedCosts", "fc-1")).toBe(0);
    expect(spentOn(result, "unsorted")).toEqual([0, 0, 0]);
    expect(restOf(result).moneyIn).toEqual([0, 0, 0]);
    expect(restOf(result).doubtful).toEqual([]);
  };

  it("with a debt from input.debts they are left out and counted, and a return too", () => {
    expectLeftOut(baselineOf(CONFIG, PAID));
  });

  it("the same for a paid-off loan", () => {
    expectLeftOut(baselineOf(CONFIG, PAID, { absent: { "loan-001": "paid-off" } }));
  });

  it("the same for a loan without a debt that has one entered by hand", () => {
    const over = {
      absent: { "loan-001": "no-balance" },
      manual: { debts: [debtOf("loan-001")] },
    } as const;
    expectLeftOut(baselineOf(CONFIG, PAID, over));
  });

  it("only those of counted accounts and months are counted", () => {
    const loans = [LOAN, loanOf("loan-002", { payee_account: "SYNTHETIC-OTHER" }, OFF)];
    const result = baselineOf({ ...CONFIG, loans }, [
      ...PAID,
      rec("2026-01-15", -2500, LENDER),
      rec("2026-05-05", -2500, LENDER),
      rec("2026-03-15", -900, { account: "SYNTHETIC-OTHER", accountId: OFF }),
    ]);
    expectLeftOut(result);
  });

  it("a payment that is also one side of a pair is a loan payment, and its other side a transfer", () => {
    const result = baselineOf({ loans: [LOAN] }, [
      rec("2026-03-15", -2500, LENDER),
      rec("2026-03-15", 2500, { accountId: A2 }),
    ]);
    expect(restOf(result).loanPayments).toEqual({ records: 1, amount: -2500 });
    expect(restOf(result).transfers).toEqual({ records: 1, amount: 2500, fitsRule: 0 });
  });
});

describe("PB6 doubtful records", () => {
  /** Recognised by account and KID: a record without the KID is unclear. */
  const UNCLEAR = loanOf("loan-u", { payee_account: "SYNTHETIC-UNCLEAR", kid: "SYNTHETIC-KID" });
  const SURE = loanOf("loan-s", { payee_account: "SYNTHETIC-LENDER" });
  const LOANS = [UNCLEAR, SURE];
  const ABSENT = { "loan-s": "no-balance" } as const;

  type Reason = "unclear-loan" | "loan-without-debt" | "ambiguous-transfer";
  /** A doubtful record of `amount` on 10 March, described as `description`, with what makes it doubtful. */
  const doubtful = (reason: Reason, amount: number, description: string) => {
    const day = "2026-03-10";
    if (reason === "unclear-loan")
      return [rec(day, amount, { account: "SYNTHETIC-UNCLEAR", description })];
    if (reason === "loan-without-debt") return [rec(day, amount, { ...LENDER, description })];
    const other = { accountId: OFF };
    return [rec(day, amount, { description }), rec(day, -amount, other), rec(day, -amount, other)];
  };
  const REASONS: readonly Reason[] = ["unclear-loan", "loan-without-debt", "ambiguous-transfer"];

  describe.each(REASONS)("%s", (reason) => {
    const RULES: ConfigOver = {
      loans: LOANS,
      incomes: [incomeRule("inc-1", { description_contains: "INCOME" })],
      fixedCosts: [costRule("fc-1", { description_contains: "FIXED" })],
      categories: [categoryRule("cat-1", { description_contains: "DAILY" })],
    };
    const resultOf = (amount: number, description: string) =>
      baselineOf(RULES, doubtful(reason, amount, description), { absent: ABSENT });
    const takenBy = (r: StoredBaseline) => [
      records(r, "incomes", "inc-1"),
      records(r, "fixedCosts", "fc-1"),
      records(r, "categories", "cat-1"),
      records(r, "categories", "unsorted"),
    ];

    it("money out goes to the fixed-cost and category rules, and else to unsorted", () => {
      const cases = [
        ["FIXED", [0, 1, 0, 0]],
        ["DAILY", [0, 0, 1, 0]],
        ["FIXED DAILY", [0, 1, 0, 0]],
        ["INCOME", [0, 0, 0, 1]],
        ["OTHER", [0, 0, 0, 1]],
      ] as const;
      for (const [description, expected] of cases) {
        const result = resultOf(-600, description);
        expect(takenBy(result), description).toEqual(expected);
        expect(restOf(result).moneyIn, description).toEqual([0, 0, 0]);
        expect(restOf(result).doubtful, description).toEqual([
          { reason, records: 1, amount: -600 },
        ]);
      }
    });

    it("money in goes to moneyIn, also when an income, fixed-cost or category rule fits", () => {
      for (const description of ["INCOME", "FIXED", "DAILY", "INCOME FIXED DAILY", "OTHER"]) {
        const result = resultOf(600, description);
        expect(takenBy(result), description).toEqual([0, 0, 0, 0]);
        expect(restOf(result).moneyIn, description).toEqual([0, 600, 0]);
        expect(restOf(result).doubtful, description).toEqual([{ reason, records: 1, amount: 600 }]);
      }
    });
  });

  it.each<NoDebtReason>(["no-balance", "no-rate", "term-ended", "no-schedule"])(
    "a loan absent with %s is a loan without a debt",
    (reason) => {
      const result = baselineOf({ loans: [SURE] }, [rec("2026-03-10", -600, LENDER)], {
        absent: { "loan-s": reason },
      });
      expect(restOf(result).doubtful).toEqual([
        { reason: "loan-without-debt", records: 1, amount: -600 },
      ]);
      expect(restOf(result).loanPayments).toEqual(NOTHING);
      expect(spentOn(result, "unsorted")).toEqual([0, 600, 0]);
    },
  );

  it("a record that fits two loans is unclear, also when both have a debt or are paid off", () => {
    const loans = [SURE, loanOf("loan-t", { payee_account: "SYNTHETIC-LENDER" })];
    const result = baselineOf({ loans }, [rec("2026-03-10", -600, LENDER)], {
      absent: { "loan-t": "paid-off" },
    });
    expect(restOf(result).doubtful).toEqual([{ reason: "unclear-loan", records: 1, amount: -600 }]);
    expect(restOf(result).loanPayments).toEqual(NOTHING);
    expect(spentOn(result, "unsorted")).toEqual([0, 600, 0]);
  });

  it("each reason has its number and signed sum, in the order of the SPEC", () => {
    const result = baselineOf(
      { loans: LOANS },
      [
        ...doubtful("ambiguous-transfer", -100, "A"),
        ...doubtful("ambiguous-transfer", 7000, "B"),
        ...doubtful("loan-without-debt", -20, "C"),
        ...doubtful("loan-without-debt", 5, "D"),
        ...doubtful("loan-without-debt", -30, "E"),
        ...doubtful("unclear-loan", -1, "F"),
      ],
      { absent: ABSENT },
    );
    expect(restOf(result).doubtful).toEqual([
      { reason: "unclear-loan", records: 1, amount: -1 },
      { reason: "loan-without-debt", records: 3, amount: -45 },
      { reason: "ambiguous-transfer", records: 2, amount: 6900 },
    ]);
    expect(spentOn(result, "unsorted")).toEqual([0, 151, 0]);
    expect(restOf(result).moneyIn).toEqual([0, 7005, 0]);
  });

  it("with two reasons the first of the list is used: a loan reason before ambiguous-transfer", () => {
    const twice = (amount: number) => [
      rec("2026-03-10", amount, { accountId: OFF }),
      rec("2026-03-10", amount, { accountId: OFF }),
    ];
    const result = baselineOf(
      { loans: LOANS },
      [
        rec("2026-03-10", -600, { account: "SYNTHETIC-UNCLEAR" }),
        ...twice(600),
        rec("2026-03-10", -900, LENDER),
        ...twice(900),
      ],
      { absent: ABSENT },
    );
    expect(restOf(result).doubtful).toEqual([
      { reason: "unclear-loan", records: 1, amount: -600 },
      { reason: "loan-without-debt", records: 1, amount: -900 },
    ]);
  });

  it("a record in a pair is a transfer and never doubtful", () => {
    const result = baselineOf(
      { loans: LOANS },
      [
        rec("2026-03-10", -600, { account: "SYNTHETIC-UNCLEAR" }),
        rec("2026-03-10", 600, { accountId: OFF }),
        rec("2026-03-10", -900, LENDER),
        rec("2026-03-10", 900, { accountId: OFF }),
      ],
      { absent: ABSENT },
    );
    expect(restOf(result).transfers).toEqual({ records: 2, amount: -1500, fitsRule: 0 });
    expect(restOf(result).doubtful).toEqual([]);
    expect(spentOn(result, "unsorted")).toEqual([0, 0, 0]);
  });

  it("only doubtful records of counted accounts and months are counted, but records of any month make one doubtful", () => {
    const result = baselineOf(
      { loans: LOANS },
      [
        // One counted side; the two others are off budget, one of them in May.
        rec("2026-04-30", -600),
        rec("2026-04-29", 600, { accountId: OFF }),
        rec("2026-05-01", 600, { accountId: OFF }),
        rec("2026-01-15", -900, LENDER),
        rec("2026-05-05", -900, LENDER),
      ],
      { absent: ABSENT },
    );
    expect(restOf(result).doubtful).toEqual([
      { reason: "ambiguous-transfer", records: 1, amount: -600 },
    ]);
    expect(spentOn(result, "unsorted")).toEqual([0, 0, 600]);
  });
});
