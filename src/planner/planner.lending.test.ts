// T026 planner Scenarios: lending checks (src/planner/SPEC.md § Rules › Lending checks; acceptance
// criteria P15–P19 and P23–P26). The facts are synthetic (fixtures/planner/data.json): rate addition
// "2", minimum rate "8", factor "4", share "80". They are not the real lending rules.
import { describe, expect, it } from "vitest";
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
  evaluate,
  IN_FORCE,
  LENDING_FACTS,
  lendingAmount,
  m,
  MAX_FACTOR,
  MAX_SHARE,
  MINIMUM_RATE,
  NEEDED_FACTS,
  netIncome,
  nok,
  NOT_APPLICABLE,
  optionsB,
  OTHER_DEBT,
  outcome,
  pct,
  plannerData,
  RATE_ADDITION,
  repoData,
  scheduleOf,
  setRate,
  STRESS_SCOPE,
  UNKNOWN_FACT,
  unwrap,
} from "../../tests/helpers/planner.js";
import { multiply } from "../core/index.js";
import { asDecimal, getFact } from "../facts/index.js";
import { amortisationSchedule } from "../loans/index.js";
import type { Change, Debt, Evaluation, LendingCheck, Plan } from "./index.js";

/** Payment + fee of row 1 for `principal` over `months` at `percent`, from src/loans. */
function firstCost(d: Debt, percent: string, principal = d.balance, months = 120): number {
  const rows = unwrap(
    amortisationSchedule({
      principal,
      annualRate: pct(percent),
      termMonths: months,
      amortisation: d.amortisation,
      feePerPayment: d.feePerPayment,
    }),
  );
  return (rows[0]?.payment ?? 0) + (rows[0]?.fee ?? 0);
}

const baselineOf = (plan: Plan, data = plannerData()): Evaluation =>
  evaluate([], { plan, data }).baseline;

const stress = (ev: Evaluation) => outcome(check(ev, "stress-test"));
const debtToIncome = (ev: Evaluation) => outcome(check(ev, "debt-to-income"));
const loanToValue = (ev: Evaluation, id = "loan-new") => outcome(check(ev, "loan-to-value", id));

/** Baseline B with a net income of 23 800: its surplus is exactly 0 (stressed cost 1 800, averages 10 000). */
const surplusZero = (over: Partial<Plan> = {}, extraOre = 0): Plan =>
  baselineB({ incomes: [netIncome("inc-001", m(nok(23_800) + extraOre))], ...over });

/** Baseline B's borrowers with `otherDebt` øre on the second one. */
const withOtherDebt = (ore: number): Partial<Plan> => ({
  borrowers: baselineB().borrowers.map((b) => (b.id === "b2" ? { ...b, otherDebt: m(ore) } : b)),
});

describe("the list of checks", () => {
  it("is stress test, debt to income, then one loan to value per added loan in plan order", () => {
    const { baseline, scenario } = evaluate([changeA(), changeA({ id: "a-second" })]);
    const names = (ev: Evaluation) => ev.lending.map((c) => [c.rule, c.subject]);
    expect(names(baseline)).toEqual([
      ["stress-test", null],
      ["debt-to-income", null],
    ]);
    expect(names(scenario)).toEqual([
      ["stress-test", null],
      ["debt-to-income", null],
      ["loan-to-value", "loan-new"],
      ["loan-to-value", "a-second"],
    ]);
  });
});

describe("P15 stress test", () => {
  it.each([
    ["5", "8"],
    ["6", "8"],
    ["6.01", "8.01"],
    ["7", "9"],
  ])("rate %s % is stressed at the larger of rate + 2 and 8: %s %", (rate, stressed) => {
    for (const amortisation of ["serial", "annuity"] as const) {
      const d = debt({ amortisation, annualRate: pct(rate), feePerPayment: nok(45) });
      expect(baselineOf(baselineB({ debts: [d] })).debts[0]?.stressedMonthlyCost).toBe(
        firstCost(d, stressed),
      );
    }
  });

  it("the rate addition and the minimum rate come from the facts", () => {
    const data = plannerData({ values: { [RATE_ADDITION]: "1.5", [MINIMUM_RATE]: "4" } });
    const d = debt({ annualRate: pct("3") });
    expect(baselineOf(baselineB({ debts: [d] }), data).debts[0]?.stressedMonthlyCost).toBe(
      firstCost(d, "4.5"),
    );
  });

  it("surplus = net income − fixed costs − stressed costs − past averages", () => {
    // 40 000 − 12 000 − 1 800 − (6 000 + 2 000 + 2 000) = 16 200
    expect(stress(baselineOf(baselineB()))).toEqual(decided("pass", m(0), nok(16_200)));
  });

  it("the surplus uses past averages, not the edited or suggested budget", () => {
    const edits = { savings: nok(1), categories: { "cat-food": nok(39_000) } };
    const plain = evaluate([changeA()]).scenario;
    expect(evaluate([changeA()], { edits }).scenario.lending).toEqual(plain.lending);
  });

  it("a surplus of exactly 0 passes and −1 øre fails", () => {
    expect(stress(baselineOf(surplusZero()))).toEqual(decided("pass", m(0), m(0)));
    expect(stress(baselineOf(surplusZero({}, -1)))).toEqual(decided("fail", m(0), m(-1)));
  });

  it("a payment-term debt is stressed over the number of rows of its current schedule", () => {
    const d = debt({
      amortisation: "annuity",
      annualRate: pct("5"),
      term: { kind: "payment", payment: nok(2_000) },
      feePerPayment: nok(45),
    });
    const rows = scheduleOf(d).length;
    expect(rows).toBeGreaterThan(60);
    expect(baselineOf(baselineB({ debts: [d] })).debts[0]?.stressedMonthlyCost).toBe(
      firstCost(d, "8", d.balance, rows),
    );
  });

  it("after set-rate, the rows of the schedule at the new rate count", () => {
    const d = debt({
      amortisation: "annuity",
      annualRate: pct("5"),
      term: { kind: "payment", payment: nok(2_000) },
    });
    const rows = scheduleOf({ ...d, annualRate: pct("9") }).length;
    expect(rows).not.toBe(scheduleOf(d).length);
    const { scenario } = evaluate([setRate("debt-001", "9")], { plan: baselineB({ debts: [d] }) });
    expect(debtCost(scenario, "debt-001").stressedMonthlyCost).toBe(
      firstCost(d, "11", d.balance, rows),
    );
  });

  it("no debts: the stressed cost is 0 and the check still runs", () => {
    expect(stress(baselineOf(baselineB({ debts: [] })))).toEqual(
      decided("pass", m(0), nok(18_000)),
    );
  });
});

describe("P16 debt to income", () => {
  it("total debt equal to the limit passes and 1 øre more fails", () => {
    // Limit: 4 × (600 000 + 400 000) = 4 000 000; the other debt is 100 000.
    const at = (balance: number) =>
      debtToIncome(
        baselineOf(
          baselineB({ debts: [debt({ balance: m(balance) })], ...withOtherDebt(10_000_000) }),
        ),
      );
    expect(at(nok(3_900_000))).toEqual(decided("pass", nok(4_000_000), nok(4_000_000)));
    expect(at(nok(3_900_000) + 1)).toEqual(decided("fail", nok(4_000_000), m(nok(4_000_000) + 1)));
  });

  it("every borrower's other debt and every listed debt count", () => {
    const plan = baselineB({
      debts: [debt(), debt({ id: "debt-002", balance: nok(30_000) })],
      borrowers: [
        { id: "b1", grossYearlyIncome: nok(600_000), otherDebt: nok(1_000) },
        { id: "b2", grossYearlyIncome: nok(400_000), otherDebt: nok(2_000) },
      ],
    });
    expect(debtToIncome(baselineOf(plan))).toMatchObject({ actual: nok(153_000) });
  });

  it("the limit is rounded down to whole øre, and the factor comes from the fact", () => {
    const data = plannerData({ values: { [MAX_FACTOR]: "2.5" } });
    const borrowers = [{ id: "b1", grossYearlyIncome: m(333), otherDebt: m(0) }];
    expect(debtToIncome(baselineOf(baselineB({ borrowers, debts: [] }), data))).toEqual(
      decided("pass", m(832), m(0)),
    );
  });

  it("no borrowers gives not-applicable", () => {
    expect(debtToIncome(baselineOf(baselineB({ borrowers: [] })))).toEqual(NOT_APPLICABLE);
  });
});

describe("P17 loan to value", () => {
  const run = (over: Parameters<typeof changeA>[0]) =>
    loanToValue(evaluate([changeA(over)]).scenario);

  it("principal + other secured debt equal to the limit passes, 1 øre more of either fails", () => {
    const limit = nok(600_000);
    const [principal, otherSecuredDebt] = [nok(450_000), nok(150_000)];
    const over = decided("fail", limit, m(limit + 1));
    expect(run({ principal, otherSecuredDebt })).toEqual(decided("pass", limit, limit));
    expect(run({ principal: m(principal + 1), otherSecuredDebt })).toEqual(over);
    expect(run({ principal, otherSecuredDebt: m(otherSecuredDebt + 1) })).toEqual(over);
  });

  it("the limit is rounded down to whole øre, and the share comes from the fact", () => {
    expect(run({ principal: m(80), propertyValue: m(101) })).toEqual(decided("pass", m(80), m(80)));
    const data = plannerData({ values: { [MAX_SHARE]: "50" } });
    expect(loanToValue(evaluate([changeA()], { data }).scenario)).toEqual(
      decided("fail", nok(375_000), nok(600_000)),
    );
  });

  it("propertyValue null gives not-applicable, whatever the other secured debt is", () => {
    for (const otherSecuredDebt of [m(0), nok(1_000_000)])
      expect(run({ propertyValue: null, otherSecuredDebt })).toEqual(NOT_APPLICABLE);
  });

  it("each added loan is checked on its own property value and other secured debt", () => {
    const { scenario } = evaluate([
      changeA(),
      changeA({ id: "loan-b", principal: nok(90_000), propertyValue: nok(100_000) }),
      changeA({ id: "loan-c", propertyValue: null }),
    ]);
    expect(loanToValue(scenario)).toEqual(decided("pass", nok(600_000), nok(600_000)));
    expect(loanToValue(scenario, "loan-b")).toEqual(decided("fail", nok(80_000), nok(90_000)));
    expect(loanToValue(scenario, "loan-c")).toEqual(NOT_APPLICABLE);
  });

  it("an added loan that is removed again has no check; a loan under a freed id has one", () => {
    const { scenario } = evaluate([
      changeA(),
      { kind: "remove-debt", debtId: "loan-new" },
      { kind: "remove-debt", debtId: "debt-001" },
      changeA({ id: "debt-001" }),
    ]);
    expect(
      scenario.lending.filter((c) => c.rule === "loan-to-value").map((c) => c.subject),
    ).toEqual(["debt-001"]);
  });
});

describe("P18 unknown facts and sources", () => {
  const knownResult = () => evaluate([changeA()]).scenario;

  for (const id of LENDING_FACTS)
    it(`${id} unknown makes exactly the checks that need it unknown`, () => {
      const known = knownResult();
      const { scenario } = evaluate([changeA()], { data: plannerData({ unknown: [id] }) });
      expect(scenario.lending).toHaveLength(known.lending.length);
      scenario.lending.forEach((c, i) => {
        if (NEEDED_FACTS[c.rule].includes(id)) expect(outcome(c), c.rule).toEqual(UNKNOWN_FACT);
        else expect(c, c.rule).toEqual(known.lending[i]);
      });
      const stressUnknown = NEEDED_FACTS["stress-test"].includes(id);
      scenario.debts.forEach((d, i) => {
        expect(d.stressedMonthlyCost).toBe(
          stressUnknown ? null : known.debts[i]?.stressedMonthlyCost,
        );
      });
      expect(scenario.budget, "the budget does not need the fact").toEqual(known.budget);
    });

  it("an unknown fact comes before not-applicable", () => {
    for (const id of NEEDED_FACTS["debt-to-income"]) {
      const data = plannerData({ unknown: [id] });
      expect(debtToIncome(baselineOf(baselineB({ borrowers: [] }), data)), id).toEqual(
        UNKNOWN_FACT,
      );
    }
    for (const id of NEEDED_FACTS["loan-to-value"]) {
      const data = plannerData({ unknown: [id] });
      const { scenario } = evaluate([changeA({ propertyValue: null })], { data });
      expect(loanToValue(scenario), id).toEqual(UNKNOWN_FACT);
    }
  });

  it("an unknown stress fact comes before other debt and before a negative surplus", () => {
    const data = plannerData({ unknown: [STRESS_SCOPE] });
    expect(stress(evaluate([changeO()], { data }).scenario)).toEqual(UNKNOWN_FACT);
    expect(stress(evaluate([addFixedCost(nok(90_000))], { data }).scenario)).toEqual(UNKNOWN_FACT);
  });

  it("sources lists every needed fact with its stored label, sorted by ref, for every status", () => {
    const labels = {
      [IN_FORCE]: "L",
      [RATE_ADDITION]: "U",
      [MAX_FACTOR]: "L",
      [MAX_SHARE]: "U",
    } as const;
    const expectSources = (c: LendingCheck, unknown: readonly string[]) => {
      expect(c.sources, `${c.rule} ${c.status}`).toEqual(
        NEEDED_FACTS[c.rule].map((ref) => ({
          ref,
          label: unknown.includes(ref) ? "?" : ((labels as Record<string, string>)[ref] ?? "V"),
        })),
      );
    };
    const seen = new Set<string>();
    const runs: [Change[], string[]][] = [
      [[changeA()], []], // pass
      [[changeA({ principal: nok(9_000_000) })], []], // fail
      [
        [
          changeA({ propertyValue: null }),
          changeO(),
          { kind: "remove-borrower", borrowerId: "b1" },
          { kind: "remove-borrower", borrowerId: "b2" },
        ],
        [],
      ], // not-applicable
      [[changeA()], [IN_FORCE]], // unknown
      [[changeA()], [...LENDING_FACTS]], // unknown, every fact
    ];
    for (const [changes, unknown] of runs) {
      const { scenario } = evaluate(changes, { data: plannerData({ labels, unknown }) });
      for (const c of scenario.lending) {
        seen.add(c.status);
        expectSources(c, unknown);
      }
    }
    expect([...seen].sort()).toEqual(["fail", "not-applicable", "pass", "unknown"]);
  });
});

describe("P19 the facts in data/ and an all-unknown data set", () => {
  // The unit checks are on data/facts.json itself, so they pass before the implementation exists.
  it.each([
    [IN_FORCE, "text"],
    [RATE_ADDITION, "percent"],
    [MINIMUM_RATE, "percent"],
    [STRESS_SCOPE, "text"],
    [MAX_FACTOR, "factor"],
    ["lending.debt_to_income.debt_scope", "text"],
    [MAX_SHARE, "percent"],
  ])("data/facts.json has %s with unit %s", (id, unit) => {
    expect(getFact(repoData().facts, id).unit).toBe(unit);
  });

  it("with data/ itself, every check lists the stored labels and takes its limit from the fact", () => {
    const data = repoData();
    const [incomeYear] = data.taxYears.keys();
    if (incomeYear === undefined) throw new Error("data/tax has no year");
    const { scenario } = evaluate([changeA()], { data, options: optionsB({ incomeYear }) });
    for (const c of scenario.lending)
      expect(c.sources).toEqual(
        NEEDED_FACTS[c.rule].map((ref) => ({ ref, label: getFact(data.facts, ref).label })),
      );
    const factor = asDecimal(getFact(data.facts, MAX_FACTOR));
    expect(debtToIncome(scenario).limit).toBe(
      factor.ok ? multiply(nok(1_000_000), factor.value, "floor") : null,
    );
  });

  it("with every lending fact unknown, every check of baseline and scenario is unknown", () => {
    const data = plannerData({ unknown: LENDING_FACTS });
    const { baseline, scenario } = evaluate([changeA()], { data });
    expect(baseline.lending).toHaveLength(2);
    expect(scenario.lending).toHaveLength(3);
    for (const c of [...baseline.lending, ...scenario.lending])
      expect(outcome(c)).toEqual(UNKNOWN_FACT);
  });
});

describe("P23 other debt in the stress test", () => {
  it("other debt of 1 øre and a surplus of 0 or more: unknown, other-debt, stressed costs still given", () => {
    for (const plan of [baselineB(withOtherDebt(1)), surplusZero(withOtherDebt(1))]) {
      const ev = baselineOf(plan);
      expect(stress(ev)).toEqual(OTHER_DEBT);
      expect(ev.debts.map((d) => d.stressedMonthlyCost)).toEqual([nok(1_800)]);
    }
  });

  it("other debt and a surplus of −1 øre: fail with the surplus as actual", () => {
    expect(stress(baselineOf(surplusZero(withOtherDebt(1), -1)))).toEqual(
      decided("fail", m(0), m(-1)),
    );
  });

  it("debt to income counts the other debt, loan to value ignores it", () => {
    const without = evaluate([changeA()]).scenario;
    const { scenario } = evaluate([changeA(), changeO(m(1))]);
    expect(debtToIncome(scenario).actual).toBe(nok(720_000) + 1);
    expect(check(scenario, "loan-to-value", "loan-new")).toEqual(
      check(without, "loan-to-value", "loan-new"),
    );
  });
});

describe("P24 credit limit", () => {
  const line = (balance: number, creditLimit: number | null): Debt =>
    debt({
      id: "debt-card",
      balance: nok(balance),
      annualRate: pct("12"),
      amortisation: "annuity",
      term: { kind: "months", months: 60 },
      feePerPayment: nok(10),
      creditLimit: creditLimit === null ? null : nok(creditLimit),
    });
  const run = (balance: number, limit: number | null) =>
    evaluate([setRate("debt-001", "5")], {
      plan: baselineB({ debts: [debt(), line(balance, limit)] }),
    });

  it.each([
    ["above the balance", 10_000, 30_000],
    ["with a balance of 0", 0, 30_000],
  ])("a limit %s is used in the stressed cost and in debt to income", (_, balance, limit) => {
    const { baseline } = run(balance, limit);
    const d = line(balance, limit);
    expect(lendingAmount(d)).toBe(nok(limit));
    expect(debtCost(baseline, "debt-card").stressedMonthlyCost).toBe(
      firstCost(d, "14", nok(limit), 60),
    );
    expect(debtToIncome(baseline).actual).toBe(nok(120_000 + limit));
  });

  it("a limit at or below the balance gives the same result as null", () => {
    for (const limit of [30_000, 29_999, 0])
      expect(run(30_000, limit), `limit ${String(limit)}`).toEqual(run(30_000, null));
  });

  it("monthly costs, first-year totals, the budget and the deduction do not change with it", () => {
    const withoutLending = (ev: Evaluation) => ({
      ...ev,
      lending: [],
      debts: ev.debts.map((d) => ({ ...d, stressedMonthlyCost: null })),
    });
    for (const balance of [0, 10_000]) {
      const [a, b] = [run(balance, null), run(balance, 90_000)];
      expect(withoutLending(b.baseline)).toEqual(withoutLending(a.baseline));
      expect(withoutLending(b.scenario)).toEqual(withoutLending(a.scenario));
      expect(b.difference).toEqual(a.difference);
      expect(b.interestDeduction).toEqual(a.interestDeduction);
    }
  });
});

describe("P25 otherSecuredDebt changes nothing but the loan-to-value check of its own loan", () => {
  it("two added loans, other secured debt on the first one", () => {
    const run = (otherSecuredDebt: ReturnType<typeof nok>) =>
      evaluate([changeA({ otherSecuredDebt }), changeA({ id: "loan-b" })]);
    const [a, b] = [run(nok(0)), run(nok(100_000))];
    const withoutOwnCheck = (ev: Evaluation) => ({
      ...ev,
      lending: ev.lending.filter((c) => c.subject !== "loan-new"),
    });
    expect({ ...b, scenario: withoutOwnCheck(b.scenario) }).toEqual({
      ...a,
      scenario: withoutOwnCheck(a.scenario),
    });
    expect(loanToValue(a.scenario)).toEqual(decided("pass", nok(600_000), nok(600_000)));
    expect(loanToValue(b.scenario)).toEqual(decided("fail", nok(600_000), nok(700_000)));
  });
});

describe("P26 reason", () => {
  it("is null for pass, fail and not-applicable, and given for unknown", () => {
    const evaluations = [
      evaluate([changeA()]),
      evaluate([changeA(), changeO()]),
      evaluate([changeA({ principal: nok(9_000_000) })]),
      evaluate([changeA({ propertyValue: null })], { plan: baselineB({ borrowers: [] }) }),
      evaluate([changeA(), changeO()], { data: plannerData({ unknown: [MAX_SHARE] }) }),
    ];
    const seen = new Set<string>();
    for (const c of evaluations.flatMap((e) => [...e.baseline.lending, ...e.scenario.lending])) {
      seen.add(`${c.status} ${String(c.reason)}`);
      if (c.status === "unknown") expect(c.reason).not.toBeNull();
      else expect(c.reason, c.status).toBeNull();
      if (c.reason === "other-debt") expect(c.rule).toBe("stress-test");
    }
    expect([...seen].sort()).toEqual([
      "fail null",
      "not-applicable null",
      "pass null",
      "unknown other-debt",
      "unknown unknown-fact",
    ]);
  });
});
