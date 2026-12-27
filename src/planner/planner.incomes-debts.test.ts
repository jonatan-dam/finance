// T026 planner Scenarios: income and debt lines (src/planner/SPEC.md § Rules › Incomes, Debts;
// acceptance criteria P9 and P10). Expected withholding and schedules come from the public APIs of
// src/tax and src/loans, as the SPEC defines them.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  baselineB,
  changeA,
  debt,
  debtArb,
  debtCost,
  errorOf,
  evaluate,
  expectedDebtCost,
  m,
  netIncome,
  nok,
  pct,
  plannerData,
  rateArb,
  scheduleOf,
  setRate,
  syntheticRules,
  tryEvaluate,
  unwrap,
} from "../../tests/helpers/planner.js";
import { sum } from "../core/index.js";
import { amortisationSchedule, scheduleFromPayment } from "../loans/index.js";
import { periodWithholding } from "../tax/index.js";
import type { Debt, Income, IncomeCard } from "./index.js";

const grossIncome = (id: string, monthly: ReturnType<typeof m>, card: IncomeCard): Income => ({
  id,
  label: `income ${id}`,
  amount: { kind: "gross", monthly, card },
});

/** The WithholdingCard the SPEC builds from an IncomeCard. */
const fullCard = (card: IncomeCard) =>
  ({
    ...card,
    holidayPayMonth: 6,
    halfTaxMonth: 12,
    holidayPayRule: "holiday-pay-exempt",
  }) as const;

describe("P9 incomes", () => {
  const PERCENT: IncomeCard = { method: "percent", percent: pct("30") };
  const TABLE: IncomeCard = { method: "table", tableNumber: "9001" };

  it("a net income has gross and withholding null, and net = monthly", () => {
    const { baseline } = evaluate([]);
    expect(baseline.incomes).toEqual([
      {
        id: "inc-001",
        label: "income inc-001",
        gross: null,
        withholding: null,
        net: nok(40_000),
      },
    ]);
    expect(baseline.netIncome).toBe(nok(40_000));
  });

  it("a gross income with a percentage card: withholding from periodWithholding, net = gross − withholding", () => {
    const rules = syntheticRules();
    for (const ore of [0, 99, 12_345, 5_000_000, 5_432_198]) {
      const gross = m(ore);
      const plan = baselineB({ incomes: [grossIncome("inc-001", gross, PERCENT)] });
      const expected = unwrap(periodWithholding(rules, fullCard(PERCENT), "month", gross)).amount;
      const { baseline } = evaluate([], { plan, rules });
      expect(baseline.incomes[0]).toEqual({
        id: "inc-001",
        label: "income inc-001",
        gross,
        withholding: expected,
        net: m(gross - expected),
      });
    }
  });

  it("a gross income with a table card: gross 50 000 in the synthetic table gives 13 000 and net 37 000", () => {
    const plan = baselineB({ incomes: [grossIncome("inc-001", nok(50_000), TABLE)] });
    const { baseline } = evaluate([], { plan, rules: syntheticRules() });
    expect(baseline.incomes[0]).toMatchObject({
      gross: nok(50_000),
      withholding: nok(13_000),
      net: nok(37_000),
    });
  });

  it("netIncome is the sum of net over all incomes, in plan order; no incomes give 0", () => {
    const plan = baselineB({
      incomes: [
        netIncome("inc-001", nok(1_000)),
        grossIncome("inc-002", nok(50_000), PERCENT),
        netIncome("inc-003", m(1)),
      ],
    });
    const { baseline } = evaluate([], { plan, rules: syntheticRules(false) });
    expect(baseline.incomes.map((i) => i.id)).toEqual(["inc-001", "inc-002", "inc-003"]);
    expect(baseline.netIncome).toBe(nok(36_000) + 1);
    expect(evaluate([], { plan: baselineB({ incomes: [] }) }).baseline.netIncome).toBe(0);
  });

  it("a gross income with withholdingRules null gives no-withholding-rules", () => {
    const plan = baselineB({
      incomes: [netIncome("inc-001", nok(1)), grossIncome("inc-002", nok(50_000), PERCENT)],
    });
    expect(errorOf(tryEvaluate([], { plan, rules: null }))).toEqual({
      kind: "no-withholding-rules",
      incomeId: "inc-002",
    });
  });

  it("a tax error is passed on unchanged: unknown-table, no-tables, above-table", () => {
    const run = (card: IncomeCard, gross: number, withTables: boolean) =>
      errorOf(
        tryEvaluate([], {
          plan: baselineB({ incomes: [grossIncome("inc-001", nok(gross), card)] }),
          rules: syntheticRules(withTables),
        }),
      );
    const wrapped = (error: unknown) => ({ kind: "withholding", incomeId: "inc-001", error });
    expect(run({ method: "table", tableNumber: "9999" }, 50_000, true)).toEqual(
      wrapped({ kind: "unknown-table", tableNumber: "9999" }),
    );
    expect(run(TABLE, 50_000, false)).toEqual(wrapped({ kind: "no-tables" }));
    expect(run(TABLE, 60_001, true)).toEqual(
      wrapped({
        kind: "above-table",
        tableNumber: "9001",
        period: "month",
        highestBasis: nok(60_000),
      }),
    );
  });
});

describe("P10 debts", () => {
  const data = plannerData();
  const cases: [string, Debt][] = [
    ["serial, rate 0", debt()],
    [
      "annuity with interest and a fee",
      debt({ amortisation: "annuity", annualRate: pct("5.25"), feePerPayment: nok(45) }),
    ],
    ["serial with interest and a fee", debt({ annualRate: pct("4"), feePerPayment: nok(45) })],
    [
      "fewer than 12 rows: the first year ends with the schedule",
      debt({ annualRate: pct("6"), term: { kind: "months", months: 5 }, feePerPayment: nok(45) }),
    ],
    [
      "a payment term uses scheduleFromPayment",
      debt({
        amortisation: "annuity",
        annualRate: pct("5"),
        term: { kind: "payment", payment: nok(2_000) },
        feePerPayment: nok(45),
      }),
    ],
    [
      "a payment above the balance: one smaller payment",
      debt({
        amortisation: "annuity",
        balance: nok(500),
        term: { kind: "payment", payment: nok(2_000) },
      }),
    ],
  ];

  it.each(cases)("%s", (_, d) => {
    const { baseline } = evaluate([], { plan: baselineB({ debts: [d] }), data });
    expect(baseline.debts).toEqual([expectedDebtCost(d, "baseline", data)]);
    expect(baseline.debts[0]?.monthlyCost).toBe((scheduleOf(d)[0]?.payment ?? 0) + d.feePerPayment);
  });

  it("property: every field of every generated debt equals its loans schedule, and the totals are sums", () => {
    fc.assert(
      fc.property(debtArb("debt-a"), debtArb("debt-b"), (a, b) => {
        const { baseline } = evaluate([], { plan: baselineB({ debts: [a, b] }), data });
        const expected = [a, b].map((d) => expectedDebtCost(d, "baseline", data));
        expect(baseline.debts).toEqual(expected);
        expect(baseline.debtCostsTotal).toBe(sum(expected.map((d) => d.monthlyCost)));
        expect(baseline.firstYearInterestTotal).toBe(sum(expected.map((d) => d.firstYearInterest)));
      }),
    );
  });

  it("a zero balance gives 0 in every field, also with a fee and a rate", () => {
    const d = debt({ balance: m(0), annualRate: pct("6"), feePerPayment: nok(45) });
    const { baseline } = evaluate([], { plan: baselineB({ debts: [d] }) });
    expect(baseline.debts[0]).toEqual({
      id: "debt-001",
      label: "existing loan",
      origin: "baseline",
      balance: m(0),
      monthlyInterest: m(0),
      monthlyPrincipal: m(0),
      monthlyFee: m(0),
      monthlyCost: m(0),
      firstYearInterest: m(0),
      firstYearPrincipal: m(0),
      firstYearFees: m(0),
      stressedMonthlyCost: m(0),
    });
    expect(baseline.debtCostsTotal).toBe(0);
  });

  it("a credit line with a zero balance has only a stressed cost", () => {
    const d = debt({ balance: m(0), creditLimit: nok(30_000), feePerPayment: nok(45) });
    const cost = evaluate([], { plan: baselineB({ debts: [d] }) }).baseline.debts[0];
    expect(cost).toMatchObject({ monthlyCost: m(0), monthlyFee: m(0), firstYearFees: m(0) });
    expect(cost?.stressedMonthlyCost).toBeGreaterThan(0);
  });

  it("no debts give no lines and zero totals", () => {
    const { baseline } = evaluate([], { plan: baselineB({ debts: [] }) });
    expect(baseline).toMatchObject({ debts: [], debtCostsTotal: 0, firstYearInterestTotal: 0 });
  });

  it("property: after set-rate a months-term debt keeps its months and a payment-term debt its payment", () => {
    fc.assert(
      fc.property(debtArb("debt-001"), rateArb, (d, annualRate) => {
        const plan = baselineB({ debts: [d] });
        const { scenario } = evaluate([{ kind: "set-rate", debtId: d.id, annualRate }], {
          plan,
          data,
        });
        const rows = unwrap(
          d.term.kind === "months"
            ? amortisationSchedule({
                principal: d.balance,
                annualRate,
                termMonths: d.term.months,
                amortisation: d.amortisation,
                feePerPayment: d.feePerPayment,
              })
            : scheduleFromPayment(d.balance, annualRate, d.term.payment, d.feePerPayment),
        );
        expect(debtCost(scenario, d.id)).toMatchObject({
          monthlyInterest: rows[0]?.interest ?? 0,
          monthlyPrincipal: rows[0]?.principal ?? 0,
          firstYearInterest: sum(rows.slice(0, 12).map((r) => r.interest)),
        });
      }),
    );
  });

  it("origin is scenario for an added loan, also after set-rate, and baseline for every other debt", () => {
    const { baseline, scenario } = evaluate([
      setRate("debt-001", "3"),
      changeA(),
      setRate("loan-new", "4"),
    ]);
    expect(scenario.debts.map((d) => [d.id, d.origin])).toEqual([
      ["debt-001", "baseline"],
      ["loan-new", "scenario"],
    ]);
    expect(baseline.debts.map((d) => d.origin)).toEqual(["baseline"]);
  });

  it("a loans error gives loan with the debt id: negative rate, too long a term, too low a payment", () => {
    const second = (over: Partial<Debt>) =>
      baselineB({ debts: [debt(), debt({ id: "debt-002", ...over })] });
    const loanError = (plan: ReturnType<typeof second>) => errorOf(tryEvaluate([], { plan }));
    expect(loanError(second({ annualRate: pct("-1") }))).toEqual({
      kind: "loan",
      debtId: "debt-002",
      error: { kind: "invalid-terms", field: "annualRate" },
    });
    expect(loanError(second({ term: { kind: "months", months: 1_201 } }))).toEqual({
      kind: "loan",
      debtId: "debt-002",
      error: { kind: "invalid-terms", field: "termMonths" },
    });
    const tooLow = second({
      amortisation: "annuity",
      annualRate: pct("12"),
      term: { kind: "payment", payment: nok(1_200) }, // row 1's interest is also 1 200
    });
    expect(loanError(tooLow)).toEqual({
      kind: "loan",
      debtId: "debt-002",
      error: { kind: "payment-too-low" },
    });
  });

  it("a loans error in the scenario only: set-rate makes the kept payment too low", () => {
    const d = debt({
      amortisation: "annuity",
      annualRate: pct("5"),
      term: { kind: "payment", payment: nok(1_200) },
    });
    const result = tryEvaluate([setRate("debt-001", "12")], { plan: baselineB({ debts: [d] }) });
    expect(errorOf(result)).toEqual({
      kind: "loan",
      debtId: "debt-001",
      error: { kind: "payment-too-low" },
    });
  });
});
