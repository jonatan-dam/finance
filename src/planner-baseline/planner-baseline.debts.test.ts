// T173 planner baseline: `baselineDebts` (src/planner-baseline/SPEC.md § Debts from the loans and § Wrong use).
// Criteria RD7 to RD11 with examples E5 and E6. The invariants are in planner-baseline.debts.properties.test.ts. The
// arguments are frozen in every call, so a change of one throws. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { entered, LOAN_1, LOAN_2 } from "../../tests/helpers/baseline-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze, evaluate } from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyIndex, factRate, fxIndex } from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, manualOf, pct, TODAY } from "../../tests/helpers/stored-baseline.js";
import type { LoanConfig } from "../config/index.js";
import { type IsoDate, rateToPercentString } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import type { BaselineData, LoanDebt, LoanDebts, NoDebtReason } from "./index.js";
import { baselineDebts } from "./index.js";

const MAX = Number.MAX_SAFE_INTEGER;
const NO_FACTS = emptyIndex();
const FX = fxIndex();

type Entries = readonly (readonly [day: IsoDate, balance: number])[];

/** The result for one loan with these entered balances. */
const debtsOf = (
  loan: LoanConfig,
  balances: Entries,
  { today = TODAY, facts = NO_FACTS }: { today?: IsoDate; facts?: FactIndex } = {},
): LoanDebts =>
  baselineDebts(deepFreeze([loan]), deepFreeze([entered(loan.id, ...balances)]), facts, today);

/** The one debt of the loan; fails the test when it is absent. */
function debtOf(...args: Parameters<typeof debtsOf>): LoanDebt {
  const { debts, absent } = debtsOf(...args);
  expect(absent).toEqual([]);
  return debts[0] ?? expect.fail("no debt");
}

function expectAbsent(reason: NoDebtReason, ...args: Parameters<typeof debtsOf>): void {
  expect(debtsOf(...args)).toStrictEqual({
    debts: [],
    absent: [{ loanId: args[0].id, reason }],
  });
}

const monthsOf = (...args: Parameters<typeof debtsOf>): number => {
  const { term } = debtOf(...args).debt;
  return term.kind === "months" ? term.months : expect.fail("the debt has a fixed payment");
};

/** The next payment that the planner computes for the debt: interest, principal and cost. */
function nextPayment({ debt }: LoanDebt): readonly number[] {
  const [cost] = evaluate([], { plan: manualOf({ debts: [debt] }) }).baseline.debts;
  if (cost === undefined) expect.fail("the planner has no debt");
  return [cost.monthlyInterest, cost.monthlyPrincipal, cost.monthlyCost];
}

const CONFIG_RATE = { source: "config", annualRate: pct("6") } as const;
const APRIL: Entries = [["2026-04-30", 12_000_000]];
const MARCH: Entries = [["2026-03-31", 900_000]];
const FEBRUARY_OFF = [{ from: "2026-02-01", to: "2026-02-28", kind: "full" }] as const;

/** The whole result for `LOAN_1` and `LOAN_2` with the balances above. */
const DEBT_1: LoanDebt = {
  debt: {
    id: "loan-001",
    label: "nickname loan-001",
    balance: m(12_000_000),
    annualRate: pct("6"),
    amortisation: "annuity",
    term: { kind: "payment", payment: m(250_000) },
    feePerPayment: m(0),
    creditLimit: null,
    propertyValue: null,
    otherSecuredDebt: m(0),
  },
  balanceDay: "2026-04-30",
  rate: CONFIG_RATE,
};
const DEBT_2: LoanDebt = {
  debt: {
    ...DEBT_1.debt,
    id: "loan-002",
    label: "nickname loan-002",
    balance: m(900_000),
    amortisation: "serial",
    term: { kind: "months", months: 9 },
    feePerPayment: m(5_000),
  },
  balanceDay: "2026-03-31",
  rate: CONFIG_RATE,
};

describe("RD7 the first line that applies decides", () => {
  /** Without a rate, with its term ended, and with a payment outside the safe range: lines 3, 4 and 5 all apply. */
  const NOTHING_RIGHT: LoanConfig = {
    ...LOAN_2,
    amortisation: "annuity",
    term_months: 4,
    rate: factRate("example.none"),
    principal_ore: m(1_000_000),
  };
  const ENDED: LoanConfig = { ...NOTHING_RIGHT, rate: LOAN_2.rate };

  it("line 1: no balance, also with principal_ore and with no rate", () => {
    expectAbsent("no-balance", NOTHING_RIGHT, []);
    expectAbsent("no-balance", { ...LOAN_1, principal_ore: m(1_000_000) }, []);
  });

  it("line 1: only a balance after today, also one of 0", () => {
    expectAbsent("no-balance", { ...LOAN_1, principal_ore: m(1_000_000) }, [
      ["2026-05-11", 12_000_000],
    ]);
    expectAbsent("no-balance", LOAN_1, [["2026-05-11", 0]]);
  });

  it("line 2: the balance 0 is paid-off, also without a rate and after the term", () => {
    expectAbsent("paid-off", LOAN_1, [["2026-04-30", 0]]);
    expectAbsent("paid-off", NOTHING_RIGHT, [["2026-03-31", 0]]);
  });

  it("line 2: only the balance that counts decides, not an older or a later one", () => {
    expectAbsent("paid-off", LOAN_1, [...APRIL, [TODAY, 0]]);
    expect(debtOf(LOAN_1, [["2026-04-29", 0], ...APRIL, ["2026-05-11", 0]])).toStrictEqual(DEBT_1);
  });

  it("line 3 before 4 and 5: no-rate, also when the term has ended", () => {
    expectAbsent("no-rate", NOTHING_RIGHT, [["2026-03-31", MAX]]);
  });

  it("line 4 before 5: term-ended, also when no schedule can be built", () => {
    expectAbsent("no-schedule", ENDED, [["2026-03-31", MAX]], { today: "2026-04-19" });
    expectAbsent("term-ended", ENDED, [["2026-03-31", MAX]]);
  });

  it("each loan is in exactly one list, both in the order of the loans", () => {
    const ids = ["loan-c", "loan-a", "loan-e", "loan-b", "loan-d"];
    const loans = ids.map((id) => ({ ...LOAN_1, id }));
    const balances = ids.map((id) =>
      entered(id, ...(id === "loan-a" || id === "loan-b" ? [] : APRIL)),
    );
    const { debts, absent } = baselineDebts(loans, balances, NO_FACTS, TODAY);
    expect(debts.map(({ debt }) => debt.id)).toEqual(["loan-c", "loan-e", "loan-d"]);
    expect(absent).toStrictEqual([
      { loanId: "loan-a", reason: "no-balance" },
      { loanId: "loan-b", reason: "no-balance" },
    ]);
  });

  it("without loans both lists are empty", () => {
    expect(baselineDebts([], [], NO_FACTS, TODAY)).toStrictEqual({ debts: [], absent: [] });
  });
});

describe("RD8 the fields of a debt (example E5)", () => {
  it("a loan with a fixed payment and no fee, and the planner's next payment", () => {
    const debt = debtOf(LOAN_1, APRIL);
    expect(debt).toStrictEqual(DEBT_1);
    expect(nextPayment(debt)).toEqual([60_000, 190_000, 250_000]);
  });

  it("a serial loan with a fee, and the planner's next payment", () => {
    const debt = debtOf(LOAN_2, MARCH);
    expect(debt).toStrictEqual(DEBT_2);
    expect(nextPayment(debt)).toEqual([4_500, 100_000, 109_500]);
  });

  it("an annuity with a term, with and without a fee", () => {
    const annuity: LoanConfig = { ...LOAN_2, amortisation: "annuity" };
    const expected: LoanDebt = { ...DEBT_2, debt: { ...DEBT_2.debt, amortisation: "annuity" } };
    expect(debtOf(annuity, MARCH)).toStrictEqual(expected);
    expect(debtOf({ ...annuity, fees_per_payment_ore: m(0) }, MARCH)).toStrictEqual({
      ...expected,
      debt: { ...expected.debt, feePerPayment: 0 },
    });
  });

  it("a fixed payment with a fee: the payment is without the fee", () => {
    expect(debtOf({ ...LOAN_1, fees_per_payment_ore: m(5_000) }, APRIL)).toStrictEqual({
      ...DEBT_1,
      debt: { ...DEBT_1.debt, feePerPayment: 5_000 },
    });
  });

  it("the balance that counts is the newest on or before today, with its own day", () => {
    expect(debtOf(LOAN_1, [...APRIL, ["2026-05-11", 11_000_000]])).toStrictEqual(DEBT_1);
    expect(debtOf(LOAN_1, [...APRIL, ["2026-05-10", 11_000_000]])).toStrictEqual({
      ...DEBT_1,
      debt: { ...DEBT_1.debt, balance: 11_000_000 },
      balanceDay: "2026-05-10",
    });
  });

  it("the remaining months are those on the day of the balance: a payment on that day is made", () => {
    expect(monthsOf(LOAN_2, [["2026-03-19", 900_000]])).toBe(10);
    expect(monthsOf(LOAN_2, [["2026-03-20", 900_000]])).toBe(9);
    // Before the first payment day.
    expect(monthsOf(LOAN_2, [["2026-01-19", 900_000]])).toBe(12);
    // Today does not change them.
    expect(monthsOf(LOAN_2, MARCH, { today: "2026-11-30" })).toBe(9);
  });

  it("a payment holiday before the day of the balance: one month more under extend, none under keep-end", () => {
    const loan = { ...LOAN_2, payment_holidays: FEBRUARY_OFF };
    expect(monthsOf({ ...loan, after_payment_holiday: "extend" }, MARCH)).toBe(10);
    expect(monthsOf({ ...loan, after_payment_holiday: "keep-end" }, MARCH)).toBe(9);
  });

  it("extra payments and holidays after the day of the balance change nothing", () => {
    const changes: readonly Partial<LoanConfig>[] = [
      {
        extra_payments: [{ date: "2026-06-20", amount_ore: m(100_000) }],
        payment_holidays: [{ from: "2026-07-01", to: "2026-08-31", kind: "full" }],
      },
      { extra_payments: [{ date: "2026-02-10", amount_ore: m(100_000) }] },
      { payment_holidays: [{ from: "2026-04-01", to: "2026-04-30", kind: "principal" }] },
    ];
    for (const change of changes)
      for (const after_payment_holiday of ["extend", "keep-end"] as const)
        for (const after_extra_payment of ["keep-term", "keep-payment"] as const)
          expect(
            debtOf({ ...LOAN_2, ...change, after_payment_holiday, after_extra_payment }, MARCH),
          ).toStrictEqual(DEBT_2);
  });
});

describe("RD9 the rate is that of today (example E6)", () => {
  const BALANCE: Entries = [["2030-06-15", 12_000_000]];
  const withSeries = (prefix: string): LoanConfig => ({ ...LOAN_1, rate: factRate(prefix) });
  const on = (today: IsoDate) =>
    debtOf(withSeries("example.loan_rate"), BALANCE, { today, facts: FX });

  it.each<[IsoDate, string, string, string]>([
    ["2030-08-10", "5", "example.loan_rate.p2", "L"],
    ["2030-06-20", "4", "example.loan_rate.p1", "V"],
    // The last day of a period and the first of the next.
    ["2030-06-30", "4", "example.loan_rate.p1", "V"],
    ["2030-07-01", "5", "example.loan_rate.p2", "L"],
    ["2030-12-31", "5", "example.loan_rate.p2", "L"],
  ])(
    "on %s: %s percent, from the fact %s with the label %s as stored",
    (today, percent, factId, label) => {
      const { debt, rate, balanceDay } = on(today);
      expect({ ...rate, annualRate: rateToPercentString(rate.annualRate) }).toStrictEqual({
        source: "fact",
        annualRate: percent,
        factId,
        label,
      });
      expect(debt.annualRate).toStrictEqual(rate.annualRate);
      expect(balanceDay).toBe("2030-06-15");
    },
  );

  it("from the config: the rate itself, without a fact, also 0", () => {
    for (const value of [pct("6"), pct("0")]) {
      const { debt, rate } = debtOf({ ...LOAN_1, rate: { source: "config", value } }, APRIL);
      expect(rate).toStrictEqual({ source: "config", annualRate: value });
      expect(debt.annualRate).toStrictEqual(value);
    }
  });

  it.each<[string, string, IsoDate]>([
    ["no period covers the day", "example.loan_rate", "2031-01-10"],
    ["no period covers the day after the last one", "example.loan_rate", "2031-01-01"],
    ["an unknown value", "example.open_rate", "2030-08-10"],
    ["another unit", "example.flat_rate", "2030-08-10"],
    ["a rate below 0", "example.neg_rate", "2030-08-10"],
    ["no such series", "example.none", "2030-08-10"],
  ])("no-rate: %s (%s)", (_case, prefix, today) => {
    expectAbsent("no-rate", withSeries(prefix), BALANCE, { today, facts: FX });
  });
});

describe("RD10 term-ended and no-schedule (example E5)", () => {
  const LAST: Entries = [["2026-03-31", 100_000]];
  const FOUR: LoanConfig = { ...LOAN_2, term_months: 4 };

  it("term-ended is decided on today: the last payment day is 2026-04-20", () => {
    expect(monthsOf(FOUR, LAST, { today: "2026-04-19" })).toBe(1);
    expectAbsent("term-ended", FOUR, LAST, { today: "2026-04-20" });
    expectAbsent("term-ended", FOUR, LAST);
  });

  it("a holiday before today under extend keeps the term from ending; under keep-end it does not", () => {
    const loan: LoanConfig = { ...FOUR, payment_holidays: FEBRUARY_OFF };
    expect(monthsOf({ ...loan, after_payment_holiday: "extend" }, LAST)).toBe(2);
    expectAbsent("term-ended", { ...loan, after_payment_holiday: "keep-end" }, LAST);
  });

  it("a payment that does not cover the first interest of 60000, or only just that, gives no-schedule", () => {
    for (const payment of [50_000, 60_000])
      expectAbsent("no-schedule", { ...LOAN_1, monthly_payment_ore: m(payment) }, APRIL);
  });

  it("1200 remaining months give a debt and 1201 do not, whatever max_schedule_rows is", () => {
    for (const max_schedule_rows of [6, 1200, 2000]) {
      const loan: LoanConfig = { ...LOAN_2, max_schedule_rows };
      expect(monthsOf({ ...loan, term_months: 1203 }, MARCH)).toBe(1200);
      expectAbsent("no-schedule", { ...loan, term_months: 1204 }, MARCH);
    }
  });

  it("the same for a fixed payment: 1200 payments give a debt and 1201 do not", () => {
    for (const max_schedule_rows of [6, 1200, 2000]) {
      const loan: LoanConfig = {
        ...LOAN_1,
        max_schedule_rows,
        monthly_payment_ore: m(100),
        rate: { source: "config", value: pct("0") },
      };
      expect(debtOf(loan, [["2026-04-30", 120_000]]).debt.balance).toBe(120_000);
      expectAbsent("no-schedule", loan, [["2026-04-30", 120_001]]);
    }
  });

  it("a payment outside the safe range gives no-schedule", () => {
    const loan: LoanConfig = { ...FOUR, amortisation: "annuity", start_date: "2026-02-01" };
    expectAbsent("no-schedule", loan, [["2026-04-30", MAX]]);
    expect(monthsOf(loan, [["2026-04-30", 1_000_000]])).toBe(1);
  });

  it("a lower max_schedule_rows and interest_rounding change nothing", () => {
    expect(debtOf({ ...LOAN_2, max_schedule_rows: 6 }, MARCH)).toStrictEqual(DEBT_2);
    for (const interest_rounding of ["half-even", "floor", "ceil", "toward-zero"] as const)
      expect(debtOf({ ...LOAN_2, interest_rounding }, MARCH)).toStrictEqual(DEBT_2);
  });

  it("what scheduleInputFromConfig throws propagates: a serial loan without a term, which no config has", () => {
    const { term_months: _term, ...loan } = LOAN_2;
    expect(_term).toBe(12);
    expect(() => debtsOf(loan, MARCH)).toThrow(/term_months/);
  });
});

describe("RD11 wrong use throws TypeError with the name of the argument and without a value", () => {
  const LOANS: readonly LoanConfig[] = [LOAN_1, LOAN_2];
  const FIRST = entered("loan-001", ...APRIL);
  const SECOND = entered("loan-002", ...MARCH);

  function expectWrongUse(
    argument: "today" | "balances",
    balances: BaselineData["loans"],
    today: IsoDate = TODAY,
    loans: readonly LoanConfig[] = LOANS,
  ): void {
    let thrown: unknown = null;
    try {
      baselineDebts(deepFreeze(loans), deepFreeze(balances), NO_FACTS, today);
    } catch (error) {
      thrown = error;
    }
    if (!(thrown instanceof TypeError)) expect.fail(`no TypeError, but ${String(thrown)}`);
    const { message } = thrown;
    expect(message).toContain(argument);
    expect(message).not.toContain(argument === "today" ? "balances" : "today");
    const entries = balances.flatMap((loan) => loan.balances);
    const values = [
      ...["loan-", today, ...entries.map(({ day }) => day)],
      ...entries.map(({ balance }) => String(balance)),
    ];
    // A message may say "at least 0", so a value of one character is not looked for.
    for (const value of values.filter((text) => text.length > 1 && text !== "null"))
      expect(message).not.toContain(value);
  }

  const WRONG_DAYS = [
    ...["", "2026-02-29", "2026-04-31", "2026-13-01", "2026-05-00", "2026-5-10", "10.05.2026"],
    ...["2026-05-10T00:00:00Z", " 2026-05-10", "2026-05-10\n"],
  ];

  it("the arguments that the cases change are accepted, also on a leap day", () => {
    for (const today of [TODAY, "2028-02-29"])
      expect(() => baselineDebts(LOANS, [FIRST, SECOND], NO_FACTS, today)).not.toThrow();
  });

  it.each(WRONG_DAYS)("today %j is not a valid calendar date", (today) => {
    expectWrongUse("today", [FIRST, SECOND], today);
    expectWrongUse("today", [], today, []);
  });

  it.each<[string, BaselineData["loans"]]>([
    ["none", []],
    ["one missing at the end", [FIRST]],
    ["one missing at the start", [SECOND]],
    ["another order", [SECOND, FIRST]],
    ["one more", [FIRST, SECOND, entered("loan-003")]],
    ["one twice in place of another", [FIRST, FIRST]],
    ["a loan that is not given", [FIRST, entered("loan-009", ...MARCH)]],
  ])("balances that are not those of the loans, in their order: %s", (_case, balances) => {
    expectWrongUse("balances", balances);
  });

  const WRONG_ENTRIES: readonly (readonly [string, BaselineData["loans"][number]])[] = [
    ["a balance of another loan", { ...FIRST, loanId: "loan-002" }],
    ["an amount below 0", entered("loan-002", ["2026-03-31", -1])],
    ...[1.5, MAX + 1, Number.NaN, "900000", null].map(
      (balance) =>
        [
          `the amount ${JSON.stringify(balance)} of the type ${typeof balance}`,
          { loanId: "loan-002", balances: [{ loanId: "loan-002", day: "2026-03-31", balance }] },
        ] as unknown as readonly [string, BaselineData["loans"][number]],
    ),
    ...WRONG_DAYS.map(
      (day) => [`the day ${JSON.stringify(day)}`, entered("loan-002", [day, 900_000])] as const,
    ),
    ["the same day twice", entered("loan-002", ["2026-03-31", 1], ["2026-03-31", 2])],
    ["days that fall", entered("loan-002", ["2026-03-31", 1], ["2026-03-30", 2])],
    ["a fault after today", entered("loan-002", ["2026-03-31", 1], ["2026-06-30", -1])],
  ];

  it.each(WRONG_ENTRIES)("an entry with %s", (_case, wrong) => {
    expectWrongUse("balances", [FIRST, wrong]);
  });

  it.each(WRONG_ENTRIES)("the same for a loan that would be absent: %s", (_case, wrong) => {
    const absent: LoanConfig = { ...LOAN_2, rate: factRate("example.none") };
    expectWrongUse("balances", [FIRST, wrong], TODAY, [LOAN_1, absent]);
  });

  it("today is checked first", () => {
    expectWrongUse("today", [], "2026-02-29");
    for (const [, wrong] of WRONG_ENTRIES) expectWrongUse("today", [FIRST, wrong], "2026-04-31");
  });

  it("the arguments are checked before any debt is made", () => {
    // The first loan would throw an error of its own when its debt is made.
    const { term_months: _term, ...broken } = { ...LOAN_2, id: "loan-001" };
    expect(_term).toBe(12);
    for (const [, wrong] of WRONG_ENTRIES)
      expectWrongUse("balances", [FIRST, wrong], TODAY, [broken, LOAN_2]);
  });
});
