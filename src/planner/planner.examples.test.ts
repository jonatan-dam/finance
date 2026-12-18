// T026 planner Scenarios: the synthetic examples of src/planner/SPEC.md § Synthetic examples, E1–E34
// (E27–E30 from T027, E31 and E32 from T029, E33 and E34 from T043; acceptance criterion P22). Amounts are whole NOK as in the SPEC's table; nok() turns them into øre.
// Baseline B, change A, change O and the options are in tests/helpers/planner.ts; the facts and the
// tax year are synthetic (fixtures/planner/data.json, fixtures/facts/data/tax/2030.json).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, readJson, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addFixedCost,
  baselineB,
  changeA,
  changeO,
  check,
  debt,
  debtCost,
  decided,
  DEDUCTION_SCOPE,
  EMOJI_100,
  EMOJI_101,
  errorOf,
  evaluate,
  inNok,
  LENDING_FACTS,
  m,
  nok,
  NOT_APPLICABLE,
  optionsB,
  OTHER_DEBT,
  outcome,
  pct,
  plannerData,
  scenarioOf,
  setRate,
  syntheticRules,
  tryEvaluate,
  UNKNOWN_FACT,
  unwrap,
  YEAR,
} from "../../tests/helpers/planner.js";
import {
  applyChanges,
  type Budget,
  type Change,
  type Evaluation,
  parseScenario,
  serialiseScenario,
  suggestBudget,
} from "./index.js";

/** A budget in whole NOK: [savings, categories in plan order, shortfall]. */
const summary = (b: Budget) => ({
  available: inNok(b.available),
  savings: inNok(b.savings.amount),
  categories: b.categories.map((c) => inNok(c.amount)),
  unallocated: inNok(b.unallocated),
  shortfall: inNok(b.shortfall),
});
const stress = (ev: Evaluation) => outcome(check(ev, "stress-test"));
const debtToIncome = (ev: Evaluation) => outcome(check(ev, "debt-to-income"));
const loanToValue = (ev: Evaluation, id = "loan-new") => outcome(check(ev, "loan-to-value", id));

const A = changeA();
const O = changeO();

const E1_BUDGET = {
  available: 27_000,
  savings: 4_000,
  categories: [13_800, 4_600, 4_600],
  unallocated: 0,
  shortfall: 0,
};

describe("P22 synthetic examples: budget", () => {
  it("E1 baseline B", () => {
    const { baseline } = evaluate([]);
    expect(debtCost(baseline, "debt-001")).toMatchObject({
      monthlyCost: nok(1_000),
      firstYearPrincipal: nok(12_000),
      firstYearInterest: 0,
    });
    expect(baseline.budget.categories.map((c) => inNok(c.pastAverage ?? m(1)))).toEqual([
      6_000, 2_000, 2_000,
    ]);
    expect(summary(baseline.budget)).toEqual(E1_BUDGET);
  });

  it("E2 change A", () => {
    const { scenario, difference } = evaluate([A]);
    expect(scenario.debtCostsTotal).toBe(nok(3_000));
    expect(summary(scenario.budget)).toEqual({
      available: 25_000,
      savings: 4_000,
      categories: [12_600, 4_200, 4_200],
      unallocated: 0,
      shortfall: 0,
    });
    expect(difference).toEqual({
      netIncome: 0,
      fixedCostsTotal: 0,
      debtCostsTotal: nok(2_000),
      firstYearInterestTotal: 0,
      available: nok(-2_000),
      savings: 0,
      categories: [
        { id: "cat-food", amount: nok(-1_200) },
        { id: "cat-transport", amount: nok(-400) },
        { id: "cat-other", amount: nok(-400) },
      ],
      unallocated: 0,
      shortfall: 0,
    });
  });

  it("E3 A, edit food 10 000", () => {
    const { budget } = evaluate([A], {
      edits: { categories: { "cat-food": nok(10_000) } },
    }).scenario;
    expect(summary(budget)).toMatchObject({ categories: [10_000, 5_500, 5_500], shortfall: 0 });
    expect(budget.categories.map((c) => c.edited)).toEqual([true, false, false]);
  });

  it("E4 A, edit food 25 000", () => {
    const { budget } = evaluate([A], {
      edits: { categories: { "cat-food": nok(25_000) } },
    }).scenario;
    expect(summary(budget)).toEqual({
      available: 25_000,
      savings: 4_000,
      categories: [25_000, 0, 0],
      unallocated: 0,
      shortfall: 4_000,
    });
  });

  it("E5 A, edit savings 6 000", () => {
    const { budget } = evaluate([A], { edits: { savings: nok(6_000) } }).scenario;
    expect(summary(budget)).toMatchObject({
      savings: 6_000,
      categories: [11_400, 3_800, 3_800],
      shortfall: 0,
    });
  });

  it("E6 A + fixed cost 30 000", () => {
    expect(summary(evaluate([A, addFixedCost(nok(30_000))]).scenario.budget)).toEqual({
      available: -5_000,
      savings: 0,
      categories: [0, 0, 0],
      unallocated: 0,
      shortfall: 5_000,
    });
  });

  it("E7 E6, edit savings 4 000", () => {
    const edits = { savings: nok(4_000) };
    const { budget } = evaluate([A, addFixedCost(nok(30_000))], { edits }).scenario;
    expect(budget.savings.edited).toBe(true);
    expect(summary(budget)).toMatchObject({ savings: 4_000, shortfall: 9_000 });
  });

  const noSavings = optionsB({ savings: { kind: "amount", monthly: m(0) } });
  const suggest = (net: ReturnType<typeof m>, categories = baselineB().categories) =>
    unwrap(
      suggestBudget(
        { netIncome: net, fixedCostsTotal: m(0), debtCostsTotal: m(0), categories },
        noSavings,
        {},
      ),
    );

  it("E8 suggestBudget: 101 øre with the weights of B", () => {
    expect(suggest(m(101)).categories.map((c) => c.amount)).toEqual([61, 20, 20]);
  });

  it("E9 two categories with no history, rest 1 000", () => {
    const categories = ["cat-a", "cat-b"].map((id) => ({ id, label: id, pastMonthly: [] }));
    expect(summary(suggest(nok(1_000), categories)).categories).toEqual([500, 500]);
  });

  it("E10 no categories, rest 1 000", () => {
    expect(summary(suggest(nok(1_000), []))).toMatchObject({ categories: [], unallocated: 1_000 });
  });

  it("E29 suggestBudget: net income −25 000 with a savings target of 10 %", () => {
    const input = {
      netIncome: nok(-25_000),
      fixedCostsTotal: m(0),
      debtCostsTotal: m(0),
      categories: baselineB().categories,
    };
    expect(summary(unwrap(suggestBudget(input, optionsB(), {})))).toEqual({
      available: -25_000,
      savings: 0,
      categories: [0, 0, 0],
      unallocated: 0,
      shortfall: 25_000,
    });
  });

  it("E33 baseline B without categories, change A: unallocated falls by 2 000 (P37)", () => {
    const { baseline, scenario, difference } = evaluate([A], {
      plan: baselineB({ categories: [] }),
    });
    expect(inNok(baseline.budget.unallocated)).toBe(23_000);
    expect(inNok(scenario.budget.unallocated)).toBe(21_000);
    expect(difference).toMatchObject({
      available: nok(-2_000),
      unallocated: nok(-2_000),
      savings: 0,
      categories: [],
      shortfall: 0,
    });
  });

  it("E34 E6: available falls by 32 000 and the shortfall rises by 5 000 (P37)", () => {
    expect(evaluate([A, addFixedCost(nok(30_000))]).difference).toMatchObject({
      available: nok(-32_000),
      unallocated: 0,
      shortfall: nok(5_000),
    });
  });
});

describe("P22 synthetic examples: incomes and errors", () => {
  /** E11's changes, with any card percent: income inc-001 is replaced by a gross income of 50 000. */
  const newJob = (percent: string): Change[] => [
    { kind: "remove-income", incomeId: "inc-001" },
    {
      kind: "add-income",
      id: "inc-new",
      label: "new job",
      grossMonthly: nok(50_000),
      card: { method: "percent", percent: pct(percent) },
    },
  ];

  it("E11 a new job: gross 50 000 with a 30 % card", () => {
    const { scenario } = evaluate(newJob("30"), { rules: syntheticRules(false) });
    expect(scenario.incomes).toEqual([
      {
        id: "inc-new",
        label: "new job",
        gross: nok(50_000),
        withholding: nok(15_000),
        net: nok(35_000),
      },
    ]);
    expect(scenario.netIncome).toBe(nok(35_000));
  });

  it("E27 E11 with a 100 % card, and with a 0 % card", () => {
    const run = (percent: string) =>
      evaluate(newJob(percent), { rules: syntheticRules(false) }).scenario;
    const all = run("100");
    expect(all.incomes[0]).toMatchObject({ withholding: nok(50_000), net: 0 });
    expect(summary(all.budget)).toEqual({
      available: -13_000,
      savings: 0,
      categories: [0, 0, 0],
      unallocated: 0,
      shortfall: 13_000,
    });
    expect(run("0").incomes[0]).toMatchObject({ withholding: 0, net: nok(50_000) });
  });

  it("E28 E11 with a card percent of 100.01: parseScenario rejects it", () => {
    const issues = errorOf(parseScenario(serialiseScenario(scenarioOf(newJob("100.01")))));
    expect(issues.map((i) => i.path)).toEqual(["changes[1].card.percent"]);
  });

  it("E28 E11 with a card percent of 100.01: applyChanges rejects it", () => {
    expect(errorOf(applyChanges(baselineB(), newJob("100.01")))).toEqual({
      kind: "invalid-plan",
      path: "incomes[0].amount.card.percent",
      rule: "card-percent-range",
    });
  });

  it("E12 a table card without withholding rules", () => {
    const change: Change = {
      kind: "add-income",
      id: "inc-new",
      label: "new job",
      grossMonthly: nok(50_000),
      card: { method: "table", tableNumber: "9001" },
    };
    expect(errorOf(tryEvaluate([change], { rules: null }))).toEqual({
      kind: "no-withholding-rules",
      incomeId: "inc-new",
    });
  });

  it("E13 set-rate of a missing debt", () => {
    expect(errorOf(tryEvaluate([setRate("debt-999", "5")]))).toEqual({
      kind: "unknown-reference",
      change: 0,
      id: "debt-999",
    });
  });
});

describe("P22 synthetic examples: the length of a name and a label", () => {
  const exampleNamed = (name: string): JsonObject =>
    setAt(readJson("fixtures/planner/scenario-example.json") as JsonObject, "name", name);
  const labelled = (label: string) => baselineB({ debts: [debt({ label })] });

  it("E31 the example document with the name 50 × 😀 parses, with the name unchanged", () => {
    expect(unwrap(parseScenario(exampleNamed(EMOJI_100))).name).toBe(EMOJI_100);
  });

  it("E31 with x added to that name: one issue, at name", () => {
    const issues = errorOf(parseScenario(exampleNamed(EMOJI_101)));
    expect(issues.map((i) => i.path)).toEqual(["name"]);
  });

  it("E32 baseline B with 50 × 😀 as the label of debt-001: the same numbers as E1", () => {
    const { baseline } = evaluate([], { plan: labelled(EMOJI_100) });
    expect(debtCost(baseline, "debt-001")).toMatchObject({
      monthlyCost: nok(1_000),
      firstYearPrincipal: nok(12_000),
      firstYearInterest: 0,
    });
    expect(baseline.budget.categories.map((c) => inNok(c.pastAverage ?? m(1)))).toEqual([
      6_000, 2_000, 2_000,
    ]);
    expect(summary(baseline.budget)).toEqual(E1_BUDGET);
  });

  it("E32 with x added to that label: invalid-plan", () => {
    expect(errorOf(tryEvaluate([], { plan: labelled(EMOJI_101) }))).toEqual({
      kind: "invalid-plan",
      path: "debts[0].label",
      rule: "label",
    });
  });
});

describe("P22 synthetic examples: lending checks and deduction", () => {
  const stressed = (ev: Evaluation) => ev.debts.map((d) => inNok(d.stressedMonthlyCost ?? m(1)));

  it("E14 A: stress test passes with a surplus of 10 200", () => {
    const { scenario } = evaluate([A]);
    expect(stressed(scenario)).toEqual([1_800, 6_000]);
    expect(stress(scenario)).toEqual(decided("pass", m(0), nok(10_200)));
  });

  it("E15 A + fixed cost 20 000: stress test fails", () => {
    expect(stress(evaluate([A, addFixedCost(nok(20_000))]).scenario)).toEqual(
      decided("fail", m(0), nok(-9_800)),
    );
  });

  it("E16 A + O: debt to income", () => {
    const limit = nok(4_000_000);
    const run = (principal = nok(600_000)) =>
      debtToIncome(evaluate([changeA({ principal }), O]).scenario);
    expect(run()).toEqual(decided("pass", limit, nok(820_000)));
    expect(run(nok(3_780_000))).toEqual(decided("pass", limit, limit));
    expect(run(m(nok(3_780_000) + 1))).toEqual(decided("fail", limit, m(limit + 1)));
  });

  it("E17 A: loan to value", () => {
    const limit = nok(600_000);
    const run = (over: Parameters<typeof changeA>[0]) =>
      loanToValue(evaluate([changeA(over)]).scenario);
    expect(run({})).toEqual(decided("pass", limit, limit));
    expect(run({ principal: m(limit + 1) })).toEqual(decided("fail", limit, m(limit + 1)));
    expect(run({ propertyValue: null })).toEqual(NOT_APPLICABLE);
  });

  it("E18 debt-001 at 6 %: interest and deduction", () => {
    const { scenario, interestDeduction } = evaluate([setRate("debt-001", "6")]);
    expect(debtCost(scenario, "debt-001")).toMatchObject({
      monthlyInterest: nok(600),
      monthlyCost: nok(1_600),
      firstYearInterest: nok(6_870),
    });
    expect(interestDeduction).toMatchObject({ status: "estimate", yearly: nok(1_374) });
  });

  it("E30 E18 with the deduction scope unknown, and with no data for the income year", () => {
    const changes = [setRate("debt-001", "6")];
    const rateRef = (year: number) => `data/tax/${String(year)}.json#ordinary_income.rate`;
    const data = plannerData({ unknown: [DEDUCTION_SCOPE] });
    expect(evaluate(changes, { data }).interestDeduction).toStrictEqual({
      status: "unknown",
      sources: [
        { ref: rateRef(YEAR), label: "V" },
        { ref: DEDUCTION_SCOPE, label: "?" },
      ],
    });
    const options = optionsB({ incomeYear: YEAR + 5 });
    expect(evaluate(changes, { options }).interestDeduction).toStrictEqual({
      status: "unknown",
      sources: [
        { ref: rateRef(YEAR + 5), label: "?" },
        { ref: DEDUCTION_SCOPE, label: "V" },
      ],
    });
  });

  it("E19 debt-001 at 7 %: stressed at 9 % (principal 1 000 + interest 900)", () => {
    expect(stressed(evaluate([setRate("debt-001", "7")]).scenario)).toEqual([1_900]);
  });

  it("E20 baseline B without borrowers", () => {
    const { baseline } = evaluate([], { plan: baselineB({ borrowers: [] }) });
    expect(debtToIncome(baseline)).toEqual(NOT_APPLICABLE);
  });

  it("E21 A with every lending fact unknown", () => {
    const { scenario } = evaluate([A], { data: plannerData({ unknown: LENDING_FACTS }) });
    expect(scenario.lending.map(outcome)).toEqual([UNKNOWN_FACT, UNKNOWN_FACT, UNKNOWN_FACT]);
  });

  it("E22 A + O: stress test unknown because of other debt", () => {
    const { scenario } = evaluate([A, O]);
    expect(stress(scenario)).toEqual(OTHER_DEBT);
    expect(stressed(scenario)).toEqual([1_800, 6_000]);
  });

  it("E23 A + O + fixed cost 20 000: stress test fails", () => {
    expect(stress(evaluate([A, O, addFixedCost(nok(20_000))]).scenario)).toEqual(
      decided("fail", m(0), nok(-9_800)),
    );
  });

  it("E24 baseline B with an unused credit line of 30 000", () => {
    const card = debt({
      id: "debt-card",
      label: "credit line",
      balance: m(0),
      term: { kind: "months", months: 100 },
      creditLimit: nok(30_000),
    });
    const { baseline } = evaluate([], { plan: baselineB({ debts: [debt(), card] }) });
    expect(debtCost(baseline, "debt-card").monthlyCost).toBe(0);
    expect(stressed(baseline)).toEqual([1_800, 500]);
    expect(stress(baseline)).toEqual(decided("pass", m(0), nok(15_700)));
    expect(debtToIncome(baseline)).toMatchObject({ status: "pass", actual: nok(150_000) });
    expect(summary(baseline.budget)).toEqual(E1_BUDGET);
  });

  it("E25 A with other secured debt 100 000", () => {
    const run = (other: ReturnType<typeof m>, propertyValue = nok(750_000)) =>
      evaluate([changeA({ otherSecuredDebt: other, propertyValue })]).scenario;
    const other = nok(100_000);
    const higherValue = nok(875_000);
    const [total, limit] = [nok(700_000), nok(600_000)];
    expect(loanToValue(run(other))).toEqual(decided("fail", limit, total));
    expect(loanToValue(run(other, higherValue))).toEqual(decided("pass", total, total));
    expect(loanToValue(run(m(other + 1), higherValue))).toEqual(
      decided("fail", total, m(total + 1)),
    );
    const plain = evaluate([A]).scenario;
    expect(run(other).debts).toEqual(plain.debts);
    expect(stress(run(other))).toEqual(stress(plain));
    expect(debtToIncome(run(other))).toEqual(debtToIncome(plain));
  });

  it("E26 debt-001 removed and added again with A's terms", () => {
    const { scenario } = evaluate([
      { kind: "remove-debt", debtId: "debt-001" },
      changeA({ id: "debt-001" }),
    ]);
    expect(scenario.debts.map((d) => [d.id, d.origin])).toEqual([["debt-001", "scenario"]]);
    expect(scenario.lending.filter((c) => c.rule === "loan-to-value")).toHaveLength(1);
    expect(loanToValue(scenario, "debt-001")).toEqual(decided("pass", nok(600_000), nok(600_000)));
  });
});

describe("P22 fixtures", () => {
  // A check on the fixture files themselves, so it passes before the implementation exists.
  it.each([
    "fixtures/planner/data.json",
    "fixtures/planner/scenario-example.json",
    "fixtures/facts/data/tax/2030.json",
  ])("%s carries _synthetic: true", (path) => {
    expect((readJson(path) as JsonObject)._synthetic).toBe(true);
  });
});
