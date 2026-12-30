// T170 planner baseline: the months that count (src/planner-baseline/SPEC.md § Months that count, § Synthetic
// examples E1; acceptance criteria PB1 and PB2). Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A1,
  A2,
  absentIds,
  build,
  categoryRule,
  configOf,
  type ConfigOver,
  costRule,
  incomeRule,
  inputOf,
  type InputOver,
  itemOf,
  loanDebt,
  loanOf,
  m,
  manualCategory,
  manualCost,
  manualIncome,
  named,
  OFF,
  rec,
  type TestRecord,
} from "../../tests/helpers/stored-baseline.js";
import type { BaselineMonths } from "./index.js";

const ONE_ACCOUNT = [[A1, true]] as const;

/** `months` with one counted account and one booked record, as in E1. */
function monthsOf(
  first: string | null,
  config: ConfigOver = {},
  over: Omit<InputOver, "records"> & { readonly more?: readonly TestRecord[] } = {},
): BaselineMonths {
  const { more = [], ...rest } = over;
  const records = [...(first === null ? [] : [rec(first, -100)]), ...more];
  return build(inputOf(configOf({ accounts: ONE_ACCOUNT, ...config }), { ...rest, records }))
    .months;
}

const counted = (months: readonly string[], wanted = 3): BaselineMonths => ({
  kind: "counted",
  months,
  wanted,
});
const none = (reason: Extract<BaselineMonths, { kind: "none" }>["reason"]): BaselineMonths => ({
  kind: "none",
  reason,
});

const NOT_WHOLE = none("no-whole-month");
const FEB_TO_APR = counted(["2026-02", "2026-03", "2026-04"]);
const JAN_TO_MAR = counted(["2026-01", "2026-02", "2026-03"]);

describe("PB1 the counted months of examples E1 (today 2026-05-10, 3 months wanted)", () => {
  it.each<[from: string, first: string, importedTo: string | null, months: BaselineMonths]>([
    ["2026-01-01", "2026-01-05", "2026-05-09", FEB_TO_APR],
    ["2026-01-01", "2026-01-05", "2026-04-30", JAN_TO_MAR],
    ["2026-01-01", "2026-01-05", "2026-05-01", FEB_TO_APR],
    ["2026-02-15", "2026-01-05", "2026-05-09", counted(["2026-03", "2026-04"])],
    ["2026-01-01", "2026-03-20", "2026-05-09", counted(["2026-03", "2026-04"])],
    ["2026-01-01", "2026-05-02", "2026-05-09", NOT_WHOLE],
    ["2026-01-01", "2026-01-05", null, none("not-imported")],
  ])("from %s, first record %s, imported to %s", (from, first, importedTo, months) => {
    expect(monthsOf(first, { from }, { importedTo })).toEqual(months);
  });

  it("a second counted account imported to 2026-03-15 makes the first row 01, 02", () => {
    const config = {
      accounts: [
        [A1, true],
        [A2, true],
      ],
    } as const;
    expect(monthsOf("2026-01-05", config, { importedTo: { [A2]: "2026-03-15" } })).toEqual(
      counted(["2026-01", "2026-02"]),
    );
  });

  it("with today 2026-04-30 and imported to 2026-04-30 the first row is 01, 02, 03", () => {
    const over = { today: "2026-04-30", importedTo: "2026-04-30" };
    expect(monthsOf("2026-01-05", {}, over)).toEqual(JAN_TO_MAR);
  });
});

describe("PB1 the edges of a whole month", () => {
  it("today: April counts on 1 May and not on 30 April, however late the import", () => {
    const importedTo = "2026-05-09";
    expect(monthsOf("2026-01-05", {}, { importedTo, today: "2026-05-01" })).toEqual(FEB_TO_APR);
    expect(monthsOf("2026-01-05", {}, { importedTo, today: "2026-04-30" })).toEqual(JAN_TO_MAR);
  });

  it("from: March counts from 2026-03-01 and not from 2026-03-02", () => {
    expect(monthsOf("2026-01-05", { from: "2026-03-01" })).toEqual(counted(["2026-03", "2026-04"]));
    expect(monthsOf("2026-01-05", { from: "2026-03-02" })).toEqual(counted(["2026-04"]));
  });

  it("the month of the first record counts, also when that record is on its last day", () => {
    expect(monthsOf("2026-03-31")).toEqual(counted(["2026-03", "2026-04"]));
  });

  it("the last day of February is the 28th in 2026 and the 29th in 2028", () => {
    expect(monthsOf("2026-01-05", {}, { importedTo: "2026-03-01", today: "2026-03-01" })).toEqual(
      counted(["2026-01", "2026-02"]),
    );
    const leap = (day: string) =>
      monthsOf("2028-01-05", { from: "2028-01-01" }, { importedTo: day, today: day });
    expect(leap("2028-02-29")).toEqual(counted(["2028-01"]));
    expect(leap("2028-03-01")).toEqual(counted(["2028-01", "2028-02"]));
  });

  it("the months go over the end of a year", () => {
    expect(
      monthsOf(
        "2025-11-03",
        { from: "2025-11-01" },
        { importedTo: "2026-02-03", today: "2026-02-03" },
      ),
    ).toEqual(counted(["2025-11", "2025-12", "2026-01"]));
  });

  it("the newest months count when there are more than wanted, and wanted shows when there are fewer", () => {
    expect(monthsOf("2026-01-05", { wanted: 1 })).toEqual(counted(["2026-04"], 1));
    expect(monthsOf("2026-01-05", { wanted: 4 })).toEqual(
      counted(["2026-01", "2026-02", "2026-03", "2026-04"], 4),
    );
    expect(monthsOf("2026-01-05", { wanted: 24 })).toEqual(
      counted(["2026-01", "2026-02", "2026-03", "2026-04"], 24),
    );
  });

  it("a whole month without a record counts", () => {
    const more = [rec("2026-04-10", -100)];
    expect(monthsOf("2026-02-10", {}, { more })).toEqual(FEB_TO_APR);
  });
});

describe("PB1 only booked records of counted accounts decide the first month", () => {
  const TWO = {
    accounts: [
      [A1, true],
      [A2, true],
      [OFF, false],
    ],
  } as const;

  it("the first record of all counted accounts counts, not that of each account", () => {
    const more = [rec("2026-02-03", -100, { accountId: A2 })];
    expect(monthsOf("2026-03-20", TWO, { more })).toEqual(FEB_TO_APR);
  });

  it.each(["pending", "vanished"] as const)("a %s record is not the first record", (status) => {
    const more = [rec("2026-02-03", -100, { status })];
    expect(monthsOf("2026-03-20", TWO, { more })).toEqual(counted(["2026-03", "2026-04"]));
  });

  it("an off-budget account has no say, by its records or by its imported day", () => {
    const more = [rec("2026-02-03", -100, { accountId: OFF })];
    for (const day of [null, "2026-02-15"])
      expect(monthsOf("2026-03-20", TWO, { more, importedTo: { [OFF]: day } })).toEqual(
        counted(["2026-03", "2026-04"]),
      );
  });
});

describe("PB2 without counted months", () => {
  it("no-account: every account is off budget", () => {
    expect(monthsOf("2026-01-05", { accounts: [[A1, false]] })).toEqual(none("no-account"));
  });

  it("not-imported: one counted account was never imported, whatever the other has", () => {
    const accounts = [
      [A1, true],
      [A2, true],
    ] as const;
    expect(monthsOf("2026-01-05", { accounts }, { importedTo: { [A2]: null } })).toEqual(
      none("not-imported"),
    );
    // Also when there is no whole month either.
    expect(monthsOf(null, { accounts }, { importedTo: { [A2]: null } })).toEqual(
      none("not-imported"),
    );
  });

  it("no-whole-month: no booked record, or none of the months is whole", () => {
    expect(monthsOf(null)).toEqual(NOT_WHOLE);
    const more = [rec("2026-01-05", -100, { status: "pending" })];
    expect(monthsOf(null, {}, { more })).toEqual(NOT_WHOLE);
    expect(monthsOf("2026-01-05", { from: "2026-04-02" })).toEqual(NOT_WHOLE);
    expect(monthsOf("2026-04-02", {}, { importedTo: "2026-04-30" })).toEqual(NOT_WHOLE);
  });

  const LOANS = [
    loanOf("loan-001", { payee_account: "SYNTHETIC-1" }),
    loanOf("loan-002", { payee_account: "SYNTHETIC-2" }),
  ];
  const RULES = {
    loans: LOANS,
    incomes: [incomeRule("inc-a", named("PAYER A")), incomeRule("inc-b", named("PAYER B"))],
    fixedCosts: [costRule("fc-a", named("SHOP A")), costRule("fc-b", named("SHOP B"))],
    categories: [categoryRule("cat-a", named("SHOP C")), categoryRule("cat-b", named("SHOP D"))],
  };
  const MANUAL = {
    incomes: [manualIncome("inc-b", 500)],
    fixedCosts: [manualCost("fc-own", 600)],
    // The second has no month at all: without counted months that is no error, and nothing is cut.
    categories: [manualCategory("cat-a", [1, 2, 3, 4, 5]), manualCategory("cat-own", [])],
    borrowers: [{ id: "b1", grossYearlyIncome: m(900), otherDebt: m(0) }],
  };
  const NONE_CASES: readonly [string, ConfigOver, InputOver][] = [
    ["no-account", { accounts: [[A1, false]] }, {}],
    ["not-imported", {}, { importedTo: null }],
    ["no-whole-month", { from: "2026-04-02" }, {}],
  ];

  it.each(NONE_CASES)(
    "%s: rules not replaced by hand are absent with no-months, and nothing comes from records",
    (reason, config, over) => {
      const result = build(
        inputOf(configOf({ ...RULES, ...config }), {
          records: [rec("2026-01-05", 700, { name: "PAYER A" })],
          absent: { "loan-002": "no-rate" },
          manual: MANUAL,
          ...over,
        }),
      );
      expect(result.months).toEqual({ kind: "none", reason });
      expect(result.rest).toBeNull();
      expect(result.historyMonths).toBeNull();
      expect(absentIds(result.absent)).toEqual([
        "debts loan-002 no-rate",
        "incomes inc-a no-months",
        "fixedCosts fc-a no-months",
        "fixedCosts fc-b no-months",
        "categories cat-b no-months",
      ]);
      expect(result.plan).toEqual({ ...MANUAL, debts: [loanDebt("loan-001").debt] });
      expect(itemOf(result, "incomes", "inc-b")).toEqual({
        list: "incomes",
        id: "inc-b",
        origin: { kind: "manual", stored: null },
        notes: [],
      });
      expect(itemOf(result, "debts", "loan-001").origin.kind).toBe("loan");
      expect(result.items).toHaveLength(6);
    },
  );
});
