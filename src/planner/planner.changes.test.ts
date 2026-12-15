// T026 planner Scenarios: plan and options validation, changes, evaluation order and thrown errors
// (src/planner/SPEC.md § Rules › Plan validation, Options validation, Changes, Evaluation order,
// Thrown errors; acceptance criteria P5, P6, P7, and from T027 P27 and P29).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addFixedCost,
  baselineB,
  changeA,
  DEDUCTION_SCOPE,
  debt,
  deepFreeze,
  errorOf,
  evaluate,
  LENDING_FACTS,
  m,
  netIncome,
  nok,
  optionsB,
  pct,
  plannerData,
  setRate,
  syntheticRules,
  tryEvaluate,
  unwrap,
} from "../../tests/helpers/planner.js";
import type { Rate } from "../core/index.js";
import { UnknownFactError } from "../facts/index.js";
import {
  applyChanges,
  type Change,
  type Debt,
  type Income,
  type Plan,
  type PlannerError,
} from "./index.js";

const NEGATIVE = -1 as ReturnType<typeof m>;

/** Baseline B with fields of one item replaced (the item at `index` of the collection). */
function withItem<K extends keyof Plan>(
  key: K,
  over: Partial<Plan[K][number]>,
  index = 0,
  plan: Plan = baselineB(),
): Plan {
  const items = plan[key].map((item, i) => (i === index ? { ...item, ...over } : item));
  return { ...plan, [key]: items };
}

const withDebt = (over: Partial<Debt>): Plan => withItem("debts", over);

/** Baseline B with a second debt, at index 1, with fields replaced. */
const withSecondDebt = (over: Partial<Debt>): Plan =>
  baselineB({ debts: [debt(), debt({ id: "debt-002", ...over })] });

/** The error for a broken baseline, which evaluateScenario and applyChanges must both give. */
function planError(plan: Plan): PlannerError {
  const error = errorOf(tryEvaluate([], { plan }));
  expect(errorOf(applyChanges(plan, [])), "applyChanges validates its result").toEqual(error);
  return error;
}

const COLLECTIONS = ["incomes", "debts", "fixedCosts", "categories", "borrowers"] as const;
const LABELLED = ["incomes", "debts", "fixedCosts", "categories"] as const;

describe("P5 plan validation rule 1: ids and labels", () => {
  for (const key of COLLECTIONS)
    it(`a bad id in ${key} gives invalid-plan, rule id`, () => {
      for (const id of ["", "-a", "Upper", "a b", "a_b", "a".repeat(65)])
        expect(planError(withItem(key, { id }))).toEqual({
          kind: "invalid-plan",
          path: `${key}[0].id`,
          rule: "id",
        });
    });

  for (const key of LABELLED)
    it(`an empty or too-long label in ${key} gives invalid-plan, rule label`, () => {
      for (const label of ["", "x".repeat(101)])
        expect(planError(withItem(key, { label }))).toEqual({
          kind: "invalid-plan",
          path: `${key}[0].label`,
          rule: "label",
        });
    });

  it("the path carries the index of the item: debts[1].id", () => {
    const plan = baselineB({ debts: [debt(), debt({ id: "Bad" })] });
    expect(planError(plan)).toEqual({ kind: "invalid-plan", path: "debts[1].id", rule: "id" });
  });

  it("ids of 1 and 64 characters and labels of 1 and 100 characters are valid", () => {
    for (const [id, label] of [
      ["0", "x"],
      ["a".repeat(64), "x".repeat(100)],
    ] as const)
      for (const key of LABELLED)
        expect(applyChanges(withItem(key, { id, label }), []).ok, key).toBe(true);
  });
});

describe("P5 plan validation rule 2: unique ids", () => {
  for (const key of COLLECTIONS)
    it(`the same id twice in ${key} gives duplicate-id with the collection`, () => {
      const plan = baselineB();
      const [first] = plan[key];
      expect(planError({ ...plan, [key]: [first, first] })).toEqual({
        kind: "duplicate-id",
        collection: key,
        id: first?.id,
      });
    });

  it("the same id in two different collections is valid", () => {
    const plan = withItem("incomes", { id: "same" }, 0, withItem("debts", { id: "same" }));
    expect(applyChanges(plan, [])).toEqual({ ok: true, value: plan });
  });
});

describe("P5 plan validation rule 3: money fields are not negative", () => {
  const gross = {
    kind: "gross",
    monthly: NEGATIVE,
    card: { method: "percent", percent: pct("30") },
  } as const;
  const cases: [string, Plan][] = [
    ["incomes[0].amount.monthly", baselineB({ incomes: [netIncome("inc-001", NEGATIVE)] })],
    ["incomes[0].amount.monthly", withItem("incomes", { amount: gross })],
    ["debts[0].balance", withDebt({ balance: NEGATIVE })],
    ["debts[0].feePerPayment", withDebt({ feePerPayment: NEGATIVE })],
    ["debts[0].creditLimit", withDebt({ creditLimit: NEGATIVE })],
    ["debts[0].propertyValue", withDebt({ propertyValue: NEGATIVE })],
    ["debts[0].otherSecuredDebt", withDebt({ otherSecuredDebt: NEGATIVE })],
    [
      "debts[0].term.payment",
      withDebt({ amortisation: "annuity", term: { kind: "payment", payment: NEGATIVE } }),
    ],
    ["fixedCosts[0].monthly", withItem("fixedCosts", { monthly: NEGATIVE })],
    [
      "categories[0].pastMonthly[1]",
      withItem("categories", { pastMonthly: [m(0), NEGATIVE, m(0), m(0)] }),
    ],
    ["borrowers[0].grossYearlyIncome", withItem("borrowers", { grossYearlyIncome: NEGATIVE })],
    ["borrowers[0].otherDebt", withItem("borrowers", { otherDebt: NEGATIVE })],
  ];
  it.each(cases)("%s", (path, plan) => {
    expect(planError(plan)).toEqual({ kind: "invalid-plan", path, rule: "non-negative" });
  });
});

describe("P5 plan validation rules 4 to 6: terms, credit limits and history length", () => {
  it("months that are not an integer of at least 1 give rule term-months", () => {
    for (const months of [0, -1, 1.5, Number.NaN])
      expect(planError(withDebt({ term: { kind: "months", months } }))).toEqual({
        kind: "invalid-plan",
        path: "debts[0].term.months",
        rule: "term-months",
      });
  });

  it("P29 a payment term on a serial debt gives rule payment-term-annuity at its amortisation", () => {
    const plan = withSecondDebt({ term: { kind: "payment", payment: nok(1_000) } });
    expect(planError(plan)).toEqual({
      kind: "invalid-plan",
      path: "debts[1].amortisation",
      rule: "payment-term-annuity",
    });
  });

  it("a payment of 0 gives rule positive-payment", () => {
    const plan = withDebt({ amortisation: "annuity", term: { kind: "payment", payment: m(0) } });
    expect(planError(plan)).toEqual({
      kind: "invalid-plan",
      path: "debts[0].term.payment",
      rule: "positive-payment",
    });
  });

  it("P29 a credit limit with a payment term gives rule credit-limit-months-term at its creditLimit", () => {
    const plan = withSecondDebt({
      amortisation: "annuity",
      term: { kind: "payment", payment: nok(2_000) },
      creditLimit: nok(150_000),
    });
    expect(planError(plan)).toEqual({
      kind: "invalid-plan",
      path: "debts[1].creditLimit",
      rule: "credit-limit-months-term",
    });
  });

  it("a credit limit with a months term is valid", () => {
    expect(applyChanges(withDebt({ creditLimit: nok(150_000) }), []).ok).toBe(true);
  });

  it("P29 the first category whose history length differs from the first one's gives rule same-history-length", () => {
    const withHistories = (lengths: readonly number[]): Plan =>
      baselineB({
        categories: lengths.map((length, i) => ({
          id: `cat-${String(i)}`,
          label: `category ${String(i)}`,
          pastMonthly: Array.from({ length }, () => nok(1)),
        })),
      });
    for (const [lengths, index] of [
      [[4, 4, 3, 2], 2],
      [[4, 1, 4], 1],
      [[0, 0, 0, 1], 3],
    ] as const)
      expect(planError(withHistories(lengths)), lengths.join(", ")).toEqual({
        kind: "invalid-plan",
        path: `categories[${String(index)}].pastMonthly`,
        rule: "same-history-length",
      });
  });
});

describe("P27 plan validation rule 3: a card percent is from 0 to 100", () => {
  const REJECTED = ["-0.01", "100.01", "100.000000000000000001"];
  const ACCEPTED = ["0", "-0", "100", "100.00"];

  const cardIncome = (id: string, percent: string, label = `income ${id}`): Income => ({
    id,
    label,
    amount: {
      kind: "gross",
      monthly: nok(50_000),
      card: { method: "percent", percent: pct(percent) },
    },
  });
  const addIncome = (percent: string): Change => ({
    kind: "add-income",
    id: "inc-new",
    label: "new job",
    grossMonthly: nok(50_000),
    card: { method: "percent", percent: pct(percent) },
  });
  const rangeError = (index: number): PlannerError => ({
    kind: "invalid-plan",
    path: `incomes[${String(index)}].amount.card.percent`,
    rule: "card-percent-range",
  });

  it.each(REJECTED)("%s in a baseline income is rejected", (percent) => {
    const plan = baselineB({
      incomes: [netIncome("inc-001", nok(1)), cardIncome("inc-002", percent)],
    });
    expect(planError(plan)).toEqual(rangeError(1));
  });

  it.each(REJECTED)("%s in an income added by add-income is rejected", (percent) => {
    expect(errorOf(applyChanges(baselineB(), [addIncome(percent)]))).toEqual(rangeError(1));
    expect(errorOf(tryEvaluate([addIncome(percent)]))).toEqual(rangeError(1));
  });

  it.each(ACCEPTED)("%s is accepted, in the baseline and in add-income", (percent) => {
    const plan = baselineB({ incomes: [cardIncome("inc-001", percent)] });
    expect(unwrap(applyChanges(plan, [addIncome(percent)])).incomes).toEqual([
      cardIncome("inc-001", percent),
      cardIncome("inc-new", percent, "new job"),
    ]);
    const rules = syntheticRules(false);
    expect(tryEvaluate([addIncome(percent)], { plan, rules }).ok).toBe(true);
  });

  it("the path names the first income with a percent outside the range", () => {
    const incomes = ["100", "100.01", "-0.01"].map((p, i) => cardIncome(`inc-${String(i)}`, p));
    expect(planError(baselineB({ incomes }))).toEqual(rangeError(1));
  });

  it("it comes after non-negative and before term-months", () => {
    const badCard = baselineB({ incomes: [cardIncome("inc-001", "100.01")] });
    const badTerm = withItem("debts", { term: { kind: "months", months: 0 } }, 0, badCard);
    const negative = withItem("borrowers", { otherDebt: NEGATIVE }, 1, badTerm);
    expect(planError(negative)).toEqual({
      kind: "invalid-plan",
      path: "borrowers[1].otherDebt",
      rule: "non-negative",
    });
    expect(planError(badTerm)).toEqual(rangeError(0));
  });
});

describe("P5 plan validation rule 7: added-loan fields are not allowed in the baseline", () => {
  it("a baseline debt with a propertyValue gives rule baseline-property-value", () => {
    for (const propertyValue of [m(0), nok(750_000)])
      expect(errorOf(tryEvaluate([], { plan: withDebt({ propertyValue }) }))).toEqual({
        kind: "invalid-plan",
        path: "debts[0].propertyValue",
        rule: "baseline-property-value",
      });
  });

  it("a baseline debt with otherSecuredDebt above 0 gives rule baseline-other-secured-debt", () => {
    expect(errorOf(tryEvaluate([], { plan: withDebt({ otherSecuredDebt: m(1) }) }))).toEqual({
      kind: "invalid-plan",
      path: "debts[0].otherSecuredDebt",
      rule: "baseline-other-secured-debt",
    });
  });

  it("rule 7 holds even when a change removes the debt again", () => {
    const changes: Change[] = [{ kind: "remove-debt", debtId: "debt-001" }];
    const plan = withDebt({ otherSecuredDebt: m(1) });
    expect(errorOf(tryEvaluate(changes, { plan }))).toMatchObject({
      rule: "baseline-other-secured-debt",
    });
  });

  it("the result of applyChanges may hold an added loan with both fields, also as its next input", () => {
    const loan = changeA({ otherSecuredDebt: nok(100_000) });
    const plan = unwrap(applyChanges(baselineB(), [loan]));
    expect(plan.debts[1]).toMatchObject({
      propertyValue: nok(750_000),
      otherSecuredDebt: nok(100_000),
    });
    expect(applyChanges(plan, [])).toEqual({ ok: true, value: plan });
  });
});

describe("P5 the first problem is returned, in the order of the rules", () => {
  const label = withItem("fixedCosts", { label: "" });
  const duplicate = (plan: Plan): Plan => ({
    ...plan,
    incomes: [...plan.incomes, ...plan.incomes],
  });
  const negative = (plan: Plan): Plan => withItem("borrowers", { otherDebt: NEGATIVE }, 0, plan);
  const term = (plan: Plan): Plan =>
    withItem("debts", { term: { kind: "months", months: 0 } }, 0, plan);
  const history = (plan: Plan): Plan => withItem("categories", { pastMonthly: [] }, 0, plan);
  const property = (plan: Plan): Plan => withItem("debts", { propertyValue: nok(1) }, 0, plan);

  it("label, then duplicate id, non-negative, term, history length, baseline property value", () => {
    const B = baselineB();
    const first = (plan: Plan) => errorOf(tryEvaluate([], { plan }));
    expect(first(property(history(term(negative(duplicate(label))))))).toMatchObject({
      rule: "label",
    });
    expect(first(property(history(term(negative(duplicate(B))))))).toMatchObject({
      kind: "duplicate-id",
    });
    expect(first(property(history(term(negative(B)))))).toMatchObject({ rule: "non-negative" });
    expect(first(property(history(term(B))))).toMatchObject({ rule: "term-months" });
    expect(first(property(history(B)))).toMatchObject({ rule: "same-history-length" });
    expect(first(property(B))).toMatchObject({ rule: "baseline-property-value" });
  });
});

describe("P6 each change kind has the stated effect, and nothing else changes", () => {
  const B = baselineB();
  const card = { method: "table", tableNumber: "9001" } as const;
  const loan = debt({
    id: "loan-new",
    label: "home",
    balance: nok(600_000),
    term: { kind: "months", months: 300 },
    propertyValue: nok(750_000),
    otherSecuredDebt: nok(5_000),
    feePerPayment: nok(50),
    annualRate: pct("4.5"),
    amortisation: "annuity",
  });
  const cases: [string, Change, Plan][] = [
    [
      "add-loan appends a debt with a months term, no credit limit and the two loan-to-value fields",
      changeA({
        otherSecuredDebt: nok(5_000),
        feePerPayment: nok(50),
        annualRate: pct("4.5"),
        amortisation: "annuity",
      }),
      { ...B, debts: [debt(), loan] },
    ],
    [
      "set-rate replaces the rate and keeps the term",
      setRate("debt-001", "6"),
      { ...B, debts: [debt({ annualRate: pct("6") })] },
    ],
    [
      "remove-debt removes the debt",
      { kind: "remove-debt", debtId: "debt-001" },
      { ...B, debts: [] },
    ],
    [
      "add-income appends a gross income",
      { kind: "add-income", id: "inc-new", label: "new job", grossMonthly: nok(50_000), card },
      {
        ...B,
        incomes: [
          ...B.incomes,
          {
            id: "inc-new",
            label: "new job",
            amount: { kind: "gross", monthly: nok(50_000), card },
          },
        ],
      },
    ],
    [
      "remove-income removes the income",
      { kind: "remove-income", incomeId: "inc-001" },
      { ...B, incomes: [] },
    ],
    [
      "add-fixed-cost appends a fixed cost",
      addFixedCost(nok(1_000)),
      {
        ...B,
        fixedCosts: [...B.fixedCosts, { id: "fc-new", label: "new cost", monthly: nok(1_000) }],
      },
    ],
    [
      "set-fixed-cost replaces the monthly amount",
      { kind: "set-fixed-cost", fixedCostId: "fc-housing", monthly: nok(12_000) },
      withItem("fixedCosts", { monthly: nok(12_000) }),
    ],
    [
      "remove-fixed-cost removes the fixed cost",
      { kind: "remove-fixed-cost", fixedCostId: "fc-housing" },
      { ...B, fixedCosts: B.fixedCosts.slice(1) },
    ],
    [
      "set-borrower replaces a borrower in place",
      { kind: "set-borrower", id: "b1", grossYearlyIncome: nok(1), otherDebt: nok(2) },
      withItem("borrowers", { grossYearlyIncome: nok(1), otherDebt: nok(2) }),
    ],
    [
      "set-borrower appends a borrower with a new id",
      { kind: "set-borrower", id: "b3", grossYearlyIncome: nok(1), otherDebt: nok(2) },
      {
        ...B,
        borrowers: [...B.borrowers, { id: "b3", grossYearlyIncome: nok(1), otherDebt: nok(2) }],
      },
    ],
    [
      "remove-borrower removes the borrower",
      { kind: "remove-borrower", borrowerId: "b1" },
      { ...B, borrowers: B.borrowers.slice(1) },
    ],
  ];

  it.each(cases)("%s", (_, change, expected) => {
    const plan = deepFreeze(baselineB());
    expect(applyChanges(plan, deepFreeze([change]))).toEqual({ ok: true, value: expected });
    expect(plan, "the input plan is not mutated").toEqual(B);
  });

  it("set-rate keeps the payment of a payment-term debt", () => {
    const term = { kind: "payment", payment: nok(2_000) } as const;
    const plan = withDebt({ amortisation: "annuity", term });
    expect(unwrap(applyChanges(plan, [setRate("debt-001", "6")])).debts[0]).toEqual(
      debt({ amortisation: "annuity", term, annualRate: pct("6") }),
    );
  });

  it("applyChanges(plan, []) deep-equals the plan", () => {
    expect(applyChanges(deepFreeze(baselineB()), [])).toEqual({ ok: true, value: B });
  });

  it("changes apply in list order: an added loan can be changed, and a freed id used again", () => {
    const result = applyChanges(baselineB(), [
      changeA(),
      setRate("loan-new", "5"),
      { kind: "remove-debt", debtId: "debt-001" },
      changeA({ id: "debt-001" }),
    ]);
    expect(unwrap(result).debts.map((d) => [d.id, d.balance, d.annualRate])).toEqual([
      ["loan-new", nok(600_000), pct("5")],
      ["debt-001", nok(600_000), pct("0")],
    ]);
  });

  it("the result is validated as a plan: an added loan of 0 months gives rule term-months", () => {
    expect(applyChanges(baselineB(), [changeA({ termMonths: 0 })])).toEqual({
      ok: false,
      error: { kind: "invalid-plan", path: "debts[1].term.months", rule: "term-months" },
    });
  });
});

describe("P7 references and added ids", () => {
  const references: [string, Change][] = [
    ["set-rate", setRate("missing-1", "5")],
    ["remove-debt", { kind: "remove-debt", debtId: "missing-1" }],
    ["remove-income", { kind: "remove-income", incomeId: "missing-1" }],
    ["set-fixed-cost", { kind: "set-fixed-cost", fixedCostId: "missing-1", monthly: nok(1) }],
    ["remove-fixed-cost", { kind: "remove-fixed-cost", fixedCostId: "missing-1" }],
    ["remove-borrower", { kind: "remove-borrower", borrowerId: "missing-1" }],
  ];

  it.each(references)(
    "%s of a missing id gives unknown-reference with the change index",
    (_, c) => {
      const before = [addFixedCost(nok(1)), changeA()];
      for (const n of [0, 1, 2])
        expect(applyChanges(baselineB(), [...before.slice(0, n), c])).toEqual({
          ok: false,
          error: { kind: "unknown-reference", change: n, id: "missing-1" },
        });
    },
  );

  it("an id of another collection is a missing id", () => {
    expect(errorOf(applyChanges(baselineB(), [setRate("inc-001", "5")]))).toEqual({
      kind: "unknown-reference",
      change: 0,
      id: "inc-001",
    });
  });

  it("set-rate after remove-debt of the same id fails at the set-rate index", () => {
    const changes: Change[] = [
      { kind: "remove-debt", debtId: "debt-001" },
      setRate("debt-001", "5"),
    ];
    expect(errorOf(applyChanges(baselineB(), changes))).toEqual({
      kind: "unknown-reference",
      change: 1,
      id: "debt-001",
    });
  });

  it("an added id already in its collection gives duplicate-id", () => {
    const card = { method: "percent", percent: pct("30") } as const;
    const cases: [Change, string, string][] = [
      [changeA({ id: "debt-001" }), "debts", "debt-001"],
      [
        { kind: "add-income", id: "inc-001", label: "x", grossMonthly: nok(1), card },
        "incomes",
        "inc-001",
      ],
      [addFixedCost(nok(1), "fc-housing"), "fixedCosts", "fc-housing"],
    ];
    for (const [change, collection, id] of cases)
      expect(errorOf(applyChanges(baselineB(), [change]))).toEqual({
        kind: "duplicate-id",
        collection,
        id,
      });
  });

  it("the same loan added twice gives duplicate-id", () => {
    expect(errorOf(applyChanges(baselineB(), [changeA(), changeA()]))).toEqual({
      kind: "duplicate-id",
      collection: "debts",
      id: "loan-new",
    });
  });
});

describe("Options validation", () => {
  it("pastMonths that is not an integer of at least 1 gives invalid-options, pastMonths", () => {
    for (const pastMonths of [0, -1, 1.5, Number.NaN])
      expect(errorOf(tryEvaluate([], { options: optionsB({ pastMonths }) }))).toEqual({
        kind: "invalid-options",
        field: "pastMonths",
      });
  });

  it("a negative savings amount or percent gives invalid-options, savings", () => {
    for (const savings of [
      { kind: "amount", monthly: NEGATIVE },
      { kind: "percent", percent: pct("-10") },
    ] as const)
      expect(errorOf(tryEvaluate([], { options: optionsB({ savings }) }))).toEqual({
        kind: "invalid-options",
        field: "savings",
      });
  });
});

describe("Evaluation order: the first error is returned", () => {
  const badOptions = optionsB({ pastMonths: 0 });
  const badPlan = withItem("incomes", { id: "" });
  const badChange = setRate("missing-1", "5");
  const gross = {
    kind: "gross",
    monthly: nok(50_000),
    card: { method: "percent", percent: pct("30") },
  } as const;
  /** A baseline whose gross income fails without withholding rules. */
  const failingIncome = withItem("incomes", { amount: gross });
  /** A baseline whose payment does not cover the interest. */
  const failingDebt = withDebt({
    amortisation: "annuity",
    annualRate: pct("12"),
    term: { kind: "payment", payment: m(1) },
  });
  const badEdits = { categories: { "cat-none": nok(1) } };

  it("options, then the baseline plan, then the changes", () => {
    expect(errorOf(tryEvaluate([badChange], { options: badOptions, plan: badPlan }))).toMatchObject(
      { kind: "invalid-options" },
    );
    expect(errorOf(tryEvaluate([badChange], { plan: badPlan }))).toMatchObject({
      kind: "invalid-plan",
    });
    expect(errorOf(tryEvaluate([badChange], { plan: failingIncome }))).toMatchObject({
      kind: "unknown-reference",
    });
  });

  it("the baseline evaluation (incomes, then debts), then the scenario evaluation with its edits", () => {
    const both: Plan = { ...failingDebt, incomes: failingIncome.incomes };
    expect(errorOf(tryEvaluate([], { plan: both, edits: badEdits }))).toMatchObject({
      kind: "no-withholding-rules",
    });
    expect(errorOf(tryEvaluate([], { plan: failingDebt, edits: badEdits }))).toMatchObject({
      kind: "loan",
    });
    expect(errorOf(tryEvaluate([], { edits: badEdits }))).toEqual({
      kind: "invalid-edit",
      id: "cat-none",
    });
  });

  it("a baseline error is returned even when the scenario removes its cause", () => {
    const remove: Change = { kind: "remove-debt", debtId: "debt-001" };
    expect(errorOf(tryEvaluate([remove], { plan: failingDebt }))).toMatchObject({
      kind: "loan",
      debtId: "debt-001",
    });
  });
});

describe("Thrown errors: programmer errors and out-of-range amounts", () => {
  it("a needed fact id missing from the data throws UnknownFactError", () => {
    for (const id of [...LENDING_FACTS, DEDUCTION_SCOPE]) {
      const data = plannerData({ omit: [id] });
      expect(() => evaluate([changeA()], { data }), id).toThrow(UnknownFactError);
    }
  });

  it("a Rate not built by core throws TypeError", () => {
    const annualRate = 0.05 as unknown as Rate;
    expect(() => tryEvaluate([], { plan: withDebt({ annualRate }) })).toThrow(TypeError);
  });

  it("a sum outside the safe-integer range throws RangeError", () => {
    const big = m(Number.MAX_SAFE_INTEGER);
    const plan = baselineB({ incomes: [netIncome("inc-001", big), netIncome("inc-002", big)] });
    expect(() => tryEvaluate([], { plan })).toThrow(RangeError);
  });
});
