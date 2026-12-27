// T026 planner Scenarios: no-change scenarios, the interest deduction, determinism, and the
// invariants over generated plans and scenarios (src/planner/SPEC.md § Rules › Interest deduction,
// § Invariants; acceptance criteria P8, P20, P21, from T027 P32, and from T043 P37 and P38).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addFixedCost,
  baselineB,
  type Case,
  caseArb,
  changeA,
  type DataEdits,
  debt,
  DEDUCTION_SCOPE,
  deepFreeze,
  evaluate,
  expectedDebtCost,
  m,
  NEEDED_FACTS,
  nok,
  optionsB,
  pct,
  plannerData,
  scenarioOf,
  setRate,
  syntheticRules,
  unknownFactsArb,
  unwrap,
  YEAR,
} from "../../tests/helpers/planner.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";
import { sum } from "../core/index.js";
import {
  applyChanges,
  type Change,
  type Evaluation,
  evaluateScenario,
  type LendingCheck,
  parseScenario,
  type Plan,
  type ScenarioEvaluation,
  serialiseScenario,
  type Source,
  suggestBudget,
} from "./index.js";

const RULES = syntheticRules(false);
const DATA = plannerData();

const run = (c: Case, data = DATA): ScenarioEvaluation =>
  evaluate(c.changes, { plan: c.plan, edits: c.edits, options: c.options, data, rules: RULES });

const total = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

describe("P8 no changes and no edits", () => {
  it("baseline B: scenario deep-equals baseline, every difference is 0, the deduction is 0", () => {
    const plan = baselineB({ debts: [debt({ annualRate: pct("6") })] });
    const result = evaluate([], { plan });
    expect(result.scenarioId).toBe("scn-test");
    expect(result.scenario).toEqual(result.baseline);
    expect(result.difference).toEqual({
      netIncome: 0,
      fixedCostsTotal: 0,
      debtCostsTotal: 0,
      firstYearInterestTotal: 0,
      available: 0,
      savings: 0,
      categories: [
        { id: "cat-food", amount: 0 },
        { id: "cat-transport", amount: 0 },
        { id: "cat-other", amount: 0 },
      ],
      unallocated: 0,
      shortfall: 0,
    });
    expect(result.interestDeduction).toMatchObject({ status: "estimate", yearly: 0 });
  });

  it("property: for every generated baseline", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const result = run({ ...c, changes: [], edits: {} });
        expect(result.scenario).toEqual(result.baseline);
        const { categories, ...totals } = result.difference;
        for (const x of [...Object.values(totals), ...categories.map((d) => d.amount)])
          expect(x).toBe(0);
        expect(result.interestDeduction).toMatchObject({ status: "estimate", yearly: 0 });
      }),
    );
  });
});

describe("P37 the differences of available and unallocated", () => {
  const plan = baselineB({ categories: [] });
  const NO_OTHER_CHANGE = { netIncome: 0, debtCostsTotal: 0, savings: 0, shortfall: 0 };

  it("a rise: a fixed cost that goes away raises both by its exact amount, in øre", () => {
    const cost = { id: "fc-extra", label: "extra", monthly: m(123_457) };
    const before = { ...plan, fixedCosts: [...plan.fixedCosts, cost] };
    const { difference } = evaluate([{ kind: "remove-fixed-cost", fixedCostId: "fc-extra" }], {
      plan: before,
    });
    expect(difference).toMatchObject({
      ...NO_OTHER_CHANGE,
      available: 123_457,
      unallocated: 123_457,
    });
  });

  it("a fall: a new fixed cost lowers both by its exact amount, in øre", () => {
    const { difference } = evaluate([addFixedCost(m(123_457), "new-cost-1")], { plan });
    expect(difference).toMatchObject({
      ...NO_OTHER_CHANGE,
      available: -123_457,
      unallocated: -123_457,
    });
  });

  it("no change: both are 0", () => {
    expect(evaluate([], { plan }).difference).toMatchObject({
      ...NO_OTHER_CHANGE,
      available: 0,
      unallocated: 0,
    });
  });

  it("an edit moves unallocated only: available stays the same", () => {
    const { difference } = evaluate([], { plan, edits: { savings: nok(5_000) } });
    expect(difference).toMatchObject({
      available: 0,
      savings: nok(1_000),
      unallocated: nok(-1_000),
      shortfall: 0,
    });
  });

  it("Difference has exactly the SPEC's fields, both new ones required and read-only (type check)", () => {
    const source = `
      import type { Money } from "../core/index.js";
      import type { Difference } from "./index.js";
      type Equal<A, B> =
        (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
      type Spec = {
        readonly netIncome: Money;
        readonly fixedCostsTotal: Money;
        readonly debtCostsTotal: Money;
        readonly firstYearInterestTotal: Money;
        readonly available: Money;
        readonly savings: Money;
        readonly categories: readonly { readonly id: string; readonly amount: Money }[];
        readonly unallocated: Money;
        readonly shortfall: Money;
      };
      export const same: Equal<Difference, Spec> = true;
    `;
    expect(typeErrors("src/planner/difference.virtual.ts", source)).toEqual([]);
  }, 30_000);

  it("ScenarioEvaluation and its parts have no other new field", () => {
    const result = evaluate([changeA()]);
    expect(Object.keys(result).sort()).toEqual([
      "baseline",
      "difference",
      "interestDeduction",
      "scenario",
      "scenarioId",
    ]);
    for (const side of [result.baseline, result.scenario]) {
      expect(Object.keys(side).sort()).toEqual([
        "budget",
        "debtCostsTotal",
        "debts",
        "firstYearInterestTotal",
        "fixedCostsTotal",
        "incomes",
        "lending",
        "netIncome",
      ]);
      expect(Object.keys(side.budget).sort()).toEqual([
        "available",
        "categories",
        "savings",
        "shortfall",
        "unallocated",
      ]);
    }
  });
});

describe("P20 interest deduction", () => {
  const ORDINARY = `data/tax/${String(YEAR)}.json#ordinary_income.rate`;
  const FINNMARK = `data/tax/${String(YEAR)}.json#ordinary_income.rate_finnmark_nord_troms`;

  /** A one-payment loan of 120 000: its first-year interest is 120 000 × rate ÷ 12. */
  const oneMonth = (percent: string): Plan =>
    baselineB({ debts: [debt({ annualRate: pct(percent), term: { kind: "months", months: 1 } })] });

  const deduction = (from: string, to: string, finnmarkZone = false, data: DataEdits = {}) => {
    const result = evaluate([setRate("debt-001", to)], {
      plan: oneMonth(from),
      options: optionsB({ finnmarkZone }),
      data: plannerData(data),
    });
    return { interest: result.difference.firstYearInterestTotal, ...result.interestDeduction };
  };

  it("is the change in first-year interest × the ordinary-income rate (synthetic 20 %)", () => {
    // Interest rises by 600; 600 × 20 % = 120.
    expect(deduction("0", "6")).toEqual({
      interest: nok(600),
      status: "estimate",
      yearly: nok(120),
      sources: [
        { ref: ORDINARY, label: "V" },
        { ref: DEDUCTION_SCOPE, label: "V" },
      ],
    });
  });

  it("is rounded toward zero to whole krone, both when interest rises and when it falls", () => {
    // Interest changes by 123; 123 × 20 % = 24.60.
    expect(deduction("0", "1.23")).toMatchObject({ interest: nok(123), yearly: nok(24) });
    expect(deduction("1.23", "0")).toMatchObject({ interest: nok(-123), yearly: nok(-24) });
  });

  it("a change below one krone gives 0, never −0", () => {
    const result = deduction("0.04", "0"); // interest falls by 4; 4 × 20 % = 0.80
    expect(result).toMatchObject({ interest: nok(-4), status: "estimate" });
    expectValidMoney(result.status === "estimate" ? result.yearly : undefined);
    expect(result).toMatchObject({ yearly: 0 });
  });

  it("with finnmarkZone the Finnmark rate is used (synthetic 15.5 %)", () => {
    // 600 × 15.5 % = 93.
    expect(deduction("0", "6", true)).toEqual({
      interest: nok(600),
      status: "estimate",
      yearly: nok(93),
      sources: [
        { ref: FINNMARK, label: "V" },
        { ref: DEDUCTION_SCOPE, label: "V" },
      ],
    });
  });

  it("the labels are the stored ones", () => {
    const data: DataEdits = {
      ordinaryIncome: { rate: { value: "10", label: "L" } },
      labels: { [DEDUCTION_SCOPE]: "U" },
    };
    expect(deduction("0", "6", false, data)).toMatchObject({
      yearly: nok(60),
      sources: [
        { ref: ORDINARY, label: "L" },
        { ref: DEDUCTION_SCOPE, label: "U" },
      ],
    });
  });

  it("an unknown rate gives unknown and names the value; only the rate in use matters", () => {
    const unknown = { value: "unknown", label: "?" } as const;
    const ordinary: DataEdits = { ordinaryIncome: { rate: unknown } };
    const finnmark: DataEdits = { ordinaryIncome: { rate_finnmark_nord_troms: unknown } };
    const ordinaryResult = deduction("0", "6", false, ordinary);
    expect(ordinaryResult.status).toBe("unknown");
    expect(ordinaryResult).not.toHaveProperty("yearly");
    expect(ordinaryResult.sources).toContainEqual({ ref: ORDINARY, label: "?" });
    const finnmarkResult = deduction("0", "6", true, finnmark);
    expect(finnmarkResult.status).toBe("unknown");
    expect(finnmarkResult.sources).toContainEqual({ ref: FINNMARK, label: "?" });
    expect(deduction("0", "6", true, ordinary)).toMatchObject({ yearly: nok(93) });
    expect(deduction("0", "6", false, finnmark)).toMatchObject({ yearly: nok(120) });
  });

  it("a missing tax year gives unknown and names the value of that year", () => {
    const { interestDeduction } = evaluate([changeA()], {
      options: optionsB({ incomeYear: YEAR + 5 }),
    });
    expect(interestDeduction.status).toBe("unknown");
    expect(interestDeduction.sources.map((s) => s.ref)).toContain(
      `data/tax/${String(YEAR + 5)}.json#ordinary_income.rate`,
    );
  });

  it("property: the exact product, truncated to whole krone", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const { difference, interestDeduction, baseline, scenario } = run(c);
        const change = scenario.firstYearInterestTotal - baseline.firstYearInterestTotal;
        expect(difference.firstYearInterestTotal).toBe(change);
        // Synthetic rates: 15.5 % = 155 / 1 000 and 20 % = 200 / 1 000; 100 øre per krone.
        const perMille = c.options.finnmarkZone ? 155n : 200n;
        const yearly = Number((BigInt(change) * perMille) / 100_000n) * 100;
        if (interestDeduction.status !== "estimate") throw new Error("expected an estimate");
        expectValidMoney(interestDeduction.yearly);
        expect(interestDeduction.yearly).toBe(yearly === 0 ? 0 : yearly);
      }),
    );
  });
});

describe("P32 the deduction is unknown without its scope fact or its tax year", () => {
  const MISSING = YEAR + 5;
  const ref = (year: number, key = "rate") =>
    `data/tax/${String(year)}.json#ordinary_income.${key}`;
  const plan = baselineB({ debts: [debt({ annualRate: pct("3") })] });
  const unknownScope = plannerData({ unknown: [DEDUCTION_SCOPE] });

  /** The whole estimate equals `unknown` with these sources, when the interest changes and when not. */
  function expectUnknown(over: Parameters<typeof evaluate>[1], sources: readonly Source[]): void {
    const changed = evaluate([setRate("debt-001", "6")], { plan, ...over });
    expect(changed.difference.firstYearInterestTotal).toBeGreaterThan(0);
    expect(changed.interestDeduction).toStrictEqual({ status: "unknown", sources });
    const unchanged = evaluate([], { plan, ...over });
    expect(unchanged.difference.firstYearInterestTotal).toBe(0);
    expect(unchanged.interestDeduction).toStrictEqual({ status: "unknown", sources });
  }

  it("the scope fact labelled ?: the rate's ref with its stored label, then the scope fact", () => {
    expectUnknown({ data: unknownScope }, [
      { ref: ref(YEAR), label: "V" },
      { ref: DEDUCTION_SCOPE, label: "?" },
    ]);
    const data = plannerData({
      unknown: [DEDUCTION_SCOPE],
      ordinaryIncome: { rate_finnmark_nord_troms: { value: "10", label: "L" } },
    });
    expectUnknown({ data, options: optionsB({ finnmarkZone: true }) }, [
      { ref: ref(YEAR, "rate_finnmark_nord_troms"), label: "L" },
      { ref: DEDUCTION_SCOPE, label: "?" },
    ]);
  });

  it("no data for the income year: the rate's ref of that year with label ?, then the scope fact", () => {
    expectUnknown({ options: optionsB({ incomeYear: MISSING }) }, [
      { ref: ref(MISSING), label: "?" },
      { ref: DEDUCTION_SCOPE, label: "V" },
    ]);
    const data = plannerData({ labels: { [DEDUCTION_SCOPE]: "U" } });
    expectUnknown({ data, options: optionsB({ incomeYear: MISSING, finnmarkZone: true }) }, [
      { ref: ref(MISSING, "rate_finnmark_nord_troms"), label: "?" },
      { ref: DEDUCTION_SCOPE, label: "U" },
    ]);
  });

  it("neither the tax year nor the scope fact: both labels are ?", () => {
    expectUnknown({ data: unknownScope, options: optionsB({ incomeYear: MISSING }) }, [
      { ref: ref(MISSING), label: "?" },
      { ref: DEDUCTION_SCOPE, label: "?" },
    ]);
  });
});

describe("P21 deterministic, and no input is mutated", () => {
  it("property: evaluateScenario and applyChanges on frozen inputs, twice, give deep-equal results", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const context = Object.freeze({ data: DATA, withholdingRules: RULES });
        const plan = deepFreeze(c.plan);
        const scenario = deepFreeze(scenarioOf(c.changes, c.edits));
        const options = deepFreeze(c.options);
        const once = evaluateScenario(context, plan, scenario, options);
        expect(once.ok).toBe(true);
        expect(evaluateScenario(context, plan, scenario, options)).toEqual(once);
        expect(applyChanges(plan, scenario.changes)).toEqual(applyChanges(plan, scenario.changes));
      }),
    );
  });

  it("suggestBudget, parseScenario and serialiseScenario on frozen inputs", () => {
    const { categories } = baselineB();
    const input = deepFreeze({
      netIncome: nok(40_000),
      fixedCostsTotal: nok(12_000),
      debtCostsTotal: nok(1_000),
      categories,
    });
    const edits = deepFreeze({ savings: nok(1), categories: { "cat-food": nok(2) } });
    const options = deepFreeze(optionsB());
    expect(suggestBudget(input, options, edits)).toEqual(suggestBudget(input, options, edits));
    const scenario = deepFreeze(scenarioOf([changeA()], edits));
    const doc = deepFreeze(serialiseScenario(scenario));
    expect(serialiseScenario(scenario)).toEqual(doc);
    expect(parseScenario(doc)).toEqual(parseScenario(doc));
  });
});

describe("Invariants over generated plans, changes, edits and options", () => {
  it("property: the budget identity holds in øre, for baseline and scenario", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const result = run(c);
        for (const ev of [result.baseline, result.scenario]) {
          const { budget } = ev;
          expect(
            ev.fixedCostsTotal +
              ev.debtCostsTotal +
              budget.savings.amount +
              total(budget.categories.map((x) => x.amount)) +
              budget.unallocated -
              budget.shortfall,
          ).toBe(ev.netIncome);
          expect(budget.available).toBe(ev.netIncome - ev.fixedCostsTotal - ev.debtCostsTotal);
          expect(ev.netIncome).toBe(total(ev.incomes.map((x) => x.net)));
        }
      }),
    );
  });

  it("property: every gross income has 0 ≤ withholding ≤ gross, so net and netIncome are never negative", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const result = run(c);
        for (const ev of [result.baseline, result.scenario]) {
          for (const { gross, withholding, net } of ev.incomes) {
            expect(net).toBeGreaterThanOrEqual(0);
            if (gross === null) continue;
            expect(withholding).toBeGreaterThanOrEqual(0);
            expect(withholding).toBeLessThanOrEqual(gross);
          }
          expect(ev.netIncome).toBeGreaterThanOrEqual(0);
        }
      }),
    );
  });

  it("property: every number in the result is a safe integer and never −0", () => {
    const walk = (value: unknown): void => {
      if (typeof value === "number") expectValidMoney(value);
      else if (typeof value === "object" && value !== null) Object.values(value).forEach(walk);
    };
    fc.assert(
      fc.property(caseArb, (c) => {
        walk(run(c));
      }),
    );
  });

  it("property: edits apply to the scenario only, and no change alters an edited value", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const withChanges = run(c);
        const withoutChanges = run({ ...c, changes: [] });
        expect(withChanges.baseline).toEqual(run({ ...c, changes: [], edits: {} }).scenario);
        for (const { budget } of [withChanges.scenario, withoutChanges.scenario]) {
          expect(budget.savings.edited).toBe(c.edits.savings !== undefined);
          if (c.edits.savings !== undefined) expect(budget.savings.amount).toBe(c.edits.savings);
          for (const line of budget.categories) {
            const edit = c.edits.categories?.[line.id];
            expect(line.edited).toBe(edit !== undefined);
            if (edit !== undefined) expect(line.amount).toBe(edit);
          }
        }
      }),
    );
  });

  it("property: every Difference field is scenario minus baseline, in plan order", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const { baseline: b, scenario: s, difference } = run(c);
        expect(difference).toEqual({
          netIncome: s.netIncome - b.netIncome,
          fixedCostsTotal: s.fixedCostsTotal - b.fixedCostsTotal,
          debtCostsTotal: s.debtCostsTotal - b.debtCostsTotal,
          firstYearInterestTotal: s.firstYearInterestTotal - b.firstYearInterestTotal,
          available: s.budget.available - b.budget.available,
          savings: s.budget.savings.amount - b.budget.savings.amount,
          categories: c.plan.categories.map(({ id }, i) => ({
            id,
            amount:
              (s.budget.categories[i]?.amount ?? NaN) - (b.budget.categories[i]?.amount ?? NaN),
          })),
          unallocated: s.budget.unallocated - b.budget.unallocated,
          shortfall: s.budget.shortfall - b.budget.shortfall,
        });
      }),
    );
  });

  it("property: P38 the two difference identities hold in øre, with shortfalls and without categories too", () => {
    const seen = { shortfall: 0, noCategories: 0, rise: 0, fall: 0 };
    fc.assert(
      fc.property(caseArb, (c) => {
        const { baseline, scenario, difference: d } = run(c);
        const costs = d.fixedCostsTotal + d.debtCostsTotal;
        expect(d.available).toBe(d.netIncome - costs);
        // The second identity, solved for unallocated: both sides are fields of Difference.
        const placed = d.savings + total(d.categories.map((x) => x.amount)) - d.shortfall;
        expect(d.unallocated).toBe(d.netIncome - costs - placed);
        if (baseline.budget.shortfall > 0 || scenario.budget.shortfall > 0) seen.shortfall += 1;
        if (c.plan.categories.length === 0) seen.noCategories += 1;
        if (scenario.budget.available > baseline.budget.available) seen.rise += 1;
        if (scenario.budget.available < baseline.budget.available) seen.fall += 1;
      }),
    );
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(5);
  });

  it("property: the scenario's debts are the debts of applyChanges, with the costs of their schedules", () => {
    fc.assert(
      fc.property(caseArb, unknownFactsArb, (c, unknown) => {
        const data = plannerData({ unknown });
        const added = new Set(c.changes.flatMap((x) => (x.kind === "add-loan" ? [x.id] : [])));
        const { debts } = unwrap(applyChanges(c.plan, c.changes));
        expect(run(c, data).scenario.debts).toEqual(
          debts.map((d) => expectedDebtCost(d, added.has(d.id) ? "scenario" : "baseline", data)),
        );
      }),
    );
  });

  it("property: a check is unknown exactly when a needed fact is, or for other debt with a surplus ≥ 0", () => {
    fc.assert(
      fc.property(caseArb, unknownFactsArb, (c, unknown) => {
        const { scenario: ev } = run(c, plannerData({ unknown }));
        const { borrowers } = unwrap(applyChanges(c.plan, c.changes));
        const otherDebt = total(borrowers.map((b) => b.otherDebt));
        for (const x of ev.lending) {
          const factUnknown = NEEDED_FACTS[x.rule].some((id) => unknown.includes(id));
          let expected: LendingCheck["reason"] = factUnknown ? "unknown-fact" : null;
          if (x.rule === "stress-test" && !factUnknown) {
            const surplus = surplusOf(ev);
            if (surplus >= 0 && otherDebt > 0) expected = "other-debt";
            else {
              expect(x.status).toBe(surplus >= 0 ? "pass" : "fail");
              expect(x).toMatchObject({ limit: 0, actual: surplus });
            }
          }
          expect(x.reason).toBe(expected);
          expect(x.status === "unknown").toBe(expected !== null);
          const decidedStatus = x.status === "pass" || x.status === "fail";
          expect(x.limit !== null && x.actual !== null).toBe(decidedStatus);
          if (decidedStatus && x.rule !== "stress-test")
            expect((x.actual ?? 0) <= (x.limit ?? 0)).toBe(x.status === "pass");
        }
      }),
    );
  });

  it("property: raising a credit limit, other debt or other secured debt never turns a check into pass", () => {
    const raiseArb = fc.record({
      limit: fc.nat(40_000_000),
      other: fc.nat(10_000_000),
      secured: fc.nat(10_000_000),
    });
    fc.assert(
      fc.property(caseArb, raiseArb, (c, { limit, other, secured }) => {
        const before = run(c).scenario.lending;
        const plan: Plan = {
          ...c.plan,
          debts: c.plan.debts.map((d) =>
            d.term.kind === "months" ? { ...d, creditLimit: m((d.creditLimit ?? 0) + limit) } : d,
          ),
        };
        const raisedOther: Plan = {
          ...c.plan,
          borrowers: c.plan.borrowers.map((b) => ({ ...b, otherDebt: m(b.otherDebt + other) })),
        };
        const changes = c.changes.map(
          (x): Change =>
            x.kind === "add-loan" ? { ...x, otherSecuredDebt: m(x.otherSecuredDebt + secured) } : x,
        );
        for (const raised of [
          { ...c, plan },
          { ...c, plan: raisedOther },
          { ...c, changes },
        ]) {
          const after = run(raised).scenario.lending;
          expect(after).toHaveLength(before.length);
          after.forEach((x, i) => {
            if (before[i]?.status !== "pass") expect(x.status).not.toBe("pass");
          });
        }
      }),
    );
  });
});

/** The SPEC's surplus, from the evaluation's own lines (only when no stress fact is unknown). */
function surplusOf(ev: Evaluation): number {
  const stressed = sum(ev.debts.map((d) => d.stressedMonthlyCost ?? m(Number.NaN)));
  const averages = total(ev.budget.categories.map((x) => x.pastAverage ?? Number.NaN));
  return ev.netIncome - ev.fixedCostsTotal - stressed - averages;
}
