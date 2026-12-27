// Shared helpers for the planner Scenarios tests (src/planner/planner.*.test.ts, T026). Test code only.
// Builders for the synthetic baseline B, change A and change O of src/planner/SPEC.md § Synthetic
// examples, the synthetic facts, and expected debt costs computed from the public API of src/loans,
// which is how the SPEC defines them. Every value is invented.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import {
  addRates,
  kroner,
  maxRate,
  type Money,
  type MoneyResult,
  ore,
  type Rate,
  rateToPercentString,
  sum,
} from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import {
  asRate,
  type FactsData,
  getFact,
  type Label,
  loadData,
  parseFacts,
  parseTaxYear,
  type TaxYear,
} from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import {
  amortisationSchedule,
  type ScheduleRow,
  scheduleFromPayment,
} from "../../src/loans/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner
import {
  type BudgetEdits,
  type Change,
  type Debt,
  type DebtCost,
  type Evaluation,
  evaluateScenario,
  type Income,
  type LendingCheck,
  type Plan,
  type PlannerError,
  type PlannerOptions,
  type Scenario,
  type ScenarioEvaluation,
} from "../../src/planner/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/tax
import {
  parseWithholdingTables,
  type WithholdingRules,
  withholdingRules,
} from "../../src/tax/index.js";
import { fact, taxDoc, unknownFact, valueOf } from "./facts.js";
import { type JsonObject, readJson, repoPath, setAt } from "./json.js";
import { bpRate as loansBpRate, pct } from "./loans.js";
import { unwrap } from "./money.js";

export { pct, unwrap };

// Deterministic property runs: a fixed seed, no time or randomness outside fast-check.
fc.configureGlobal({ seed: 26026, numRuns: 100, includeErrorInReport: true });

/**
 * A Rate of `bp` hundredths of a percent, built from its shortest percent string, so that a round trip
 * through a scenario document gives a deep-equal Rate.
 */
export const bpRate = (bp: number): Rate => pct(rateToPercentString(loansBpRate(bp)));

/** Whole NOK as Money. */
export const nok = (n: number): Money => kroner(n);

/** Øre as Money. */
export const m = (n: number): Money => ore(n);

/** Money back to a plain number of whole NOK, for short readable assertions; fails on loose øre. */
export function inNok(x: Money): number {
  if (x % 100 !== 0) throw new Error(`expected whole NOK, got ${String(x)} øre`);
  return x === 0 ? 0 : x / 100;
}

/** The error of a result; fails the test when it is ok. */
export function errorOf<T, E>(r: MoneyResult<T, E>): E {
  if (r.ok) throw new Error("expected an error, got ok");
  return r.error;
}

/** U+1F600: one code point, two UTF-16 code units (SPEC § Name and label length, T029). */
export const EMOJI = "\u{1f600}";
/** The longest allowed label or name made of EMOJI: 100 code units, 50 code points. */
export const EMOJI_100 = EMOJI.repeat(50);
/** One code unit too long: 101 code units, but only 51 code points. */
export const EMOJI_101 = `${EMOJI_100}x`;

/** Freezes plain objects and arrays in depth, so a mutation throws a TypeError. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

// ---- Synthetic data (fixtures/planner/data.json and the synthetic tax year 2030) ----

/** The synthetic income year: ordinary-income rate "20", Finnmark rate "15.5" (fixtures/facts/data/tax/2030.json). */
export const YEAR = 2030;

export const IN_FORCE = "lending.regulation.in_force";
export const RATE_ADDITION = "lending.stress_test.rate_addition";
export const MINIMUM_RATE = "lending.stress_test.minimum_rate";
export const STRESS_SCOPE = "lending.stress_test.scope";
export const MAX_FACTOR = "lending.debt_to_income.max_factor";
export const DEBT_SCOPE = "lending.debt_to_income.debt_scope";
export const MAX_SHARE = "lending.loan_to_value.max_share";
export const DEDUCTION_SCOPE = "tax.interest_deduction.scope";

/** The SPEC's table "Facts needed", each list sorted by id. */
export const NEEDED_FACTS: Readonly<Record<LendingCheck["rule"], readonly string[]>> = {
  "stress-test": [IN_FORCE, MINIMUM_RATE, RATE_ADDITION, STRESS_SCOPE].sort(),
  "debt-to-income": [IN_FORCE, MAX_FACTOR, DEBT_SCOPE].sort(),
  "loan-to-value": [IN_FORCE, MAX_SHARE].sort(),
};

/** Every lending fact id of the SPEC's table, once. */
export const LENDING_FACTS: readonly string[] = [
  ...new Set(Object.values(NEEDED_FACTS).flat()),
].sort();

type FixtureData = {
  facts: { id: string; unit: string; value: string }[];
  withholding_table_lines: string[];
};

const fixtureData = (): FixtureData =>
  readJson("fixtures/planner/data.json") as unknown as FixtureData;

export type DataEdits = {
  /** Fact ids made unknown (value "unknown", label "?"). */
  readonly unknown?: readonly string[];
  /** Fact ids left out. */
  readonly omit?: readonly string[];
  /** Other values by fact id. */
  readonly values?: Readonly<Record<string, string>>;
  /** Other labels by fact id (default "V"). */
  readonly labels?: Readonly<Record<string, Exclude<Label, "?">>>;
  /** Replaces leaves of the synthetic tax year's `ordinary_income`. */
  readonly ordinaryIncome?: Readonly<
    Partial<Record<"rate" | "rate_finnmark_nord_troms", { value: string; label: Label }>>
  >;
};

/** The synthetic facts and tax year, with edits. */
export function plannerData(edits: DataEdits = {}): FactsData {
  const facts = fixtureData()
    .facts.filter((f) => !(edits.omit ?? []).includes(f.id))
    .map((f) =>
      (edits.unknown ?? []).includes(f.id)
        ? unknownFact(f.id, f.unit)
        : fact(f.id, {
            unit: f.unit,
            value: edits.values?.[f.id] ?? f.value,
            label: edits.labels?.[f.id] ?? "V",
          }),
    );
  const doc: JsonObject = taxDoc(YEAR);
  for (const [key, leaf] of Object.entries(edits.ordinaryIncome ?? {}))
    setAt(doc, `ordinary_income.${key}`, { ...leaf, unit: "percent" });
  const year: TaxYear = valueOf(parseTaxYear(doc, `data/tax/${String(YEAR)}.json`));
  return {
    facts: valueOf(parseFacts({ _synthetic: true, facts }, "synthetic/facts.json")),
    taxYears: new Map([[YEAR, year]]),
  };
}

/** The repository's own data/ directory, for checks on fact ids, units and stored labels. */
export function repoData(): FactsData {
  return valueOf(loadData(repoPath("data")));
}

/** Synthetic withholding rules with the synthetic table "9001" (40 000 → 10 000, 50 000 → 13 000, 60 000 → 17 000). */
export function syntheticRules(withTables = true): WithholdingRules {
  const text = `${fixtureData().withholding_table_lines.join("\n")}\n`;
  const tables = withTables ? unwrap(parseWithholdingTables(text, YEAR)) : null;
  return unwrap(withholdingRules(plannerData(), YEAR, tables));
}

// ---- Baseline B, change A, change O ----

export function netIncome(id: string, monthly: Money): Income {
  return { id, label: `income ${id}`, amount: { kind: "net", monthly } };
}

/** Debt `debt-001` of baseline B: serial, 120 000, rate "0", 120 months, fee 0; `over` replaces fields. */
export function debt(over: Partial<Debt> = {}): Debt {
  return {
    id: "debt-001",
    label: "existing loan",
    balance: nok(120_000),
    annualRate: pct("0"),
    amortisation: "serial",
    term: { kind: "months", months: 120 },
    feePerPayment: m(0),
    creditLimit: null,
    propertyValue: null,
    otherSecuredDebt: m(0),
    ...over,
  };
}

/** The SPEC's shared baseline B; `over` replaces whole collections. */
export function baselineB(over: Partial<Plan> = {}): Plan {
  const category = (id: string, past: number[]) => ({
    id,
    label: `category ${id}`,
    pastMonthly: past.map(nok),
  });
  return {
    incomes: [netIncome("inc-001", nok(40_000))],
    debts: [debt()],
    fixedCosts: [
      { id: "fc-housing", label: "housing", monthly: nok(10_000) },
      { id: "fc-insurance", label: "insurance", monthly: nok(2_000) },
    ],
    categories: [
      category("cat-food", [6_000, 6_000, 6_000, 6_000]),
      category("cat-transport", [9_000, 2_000, 2_000, 2_000]),
      category("cat-other", [2_000, 2_000, 2_000, 2_000]),
    ],
    borrowers: [
      { id: "b1", grossYearlyIncome: nok(600_000), otherDebt: m(0) },
      { id: "b2", grossYearlyIncome: nok(400_000), otherDebt: m(0) },
    ],
    ...over,
  };
}

/** The SPEC's options for baseline B: 3 past months, savings 10 %, the synthetic year. */
export function optionsB(over: Partial<PlannerOptions> = {}): PlannerOptions {
  return {
    incomeYear: YEAR,
    finnmarkZone: false,
    savings: { kind: "percent", percent: pct("10") },
    pastMonths: 3,
    ...over,
  };
}

export type AddLoan = Extract<Change, { kind: "add-loan" }>;

/** The SPEC's change A: serial loan of 600 000 at rate "0" over 300 months, property value 750 000. */
export function changeA(over: Partial<AddLoan> = {}): AddLoan {
  return {
    kind: "add-loan",
    id: "loan-new",
    label: "home",
    principal: nok(600_000),
    annualRate: pct("0"),
    amortisation: "serial",
    termMonths: 300,
    feePerPayment: m(0),
    propertyValue: nok(750_000),
    otherSecuredDebt: m(0),
    ...over,
  };
}

/** The SPEC's change O: borrower `b2` gets other debt of 100 000 (or `otherDebt`). */
export function changeO(otherDebt: Money = nok(100_000)): Change {
  return { kind: "set-borrower", id: "b2", grossYearlyIncome: nok(400_000), otherDebt };
}

export function addFixedCost(monthly: Money, id = "fc-new"): Change {
  return { kind: "add-fixed-cost", id, label: "new cost", monthly };
}

export function setRate(debtId: string, percent: string): Change {
  return { kind: "set-rate", debtId, annualRate: pct(percent) };
}

// ---- Running evaluateScenario ----

export function scenarioOf(changes: readonly Change[], edits: BudgetEdits = {}): Scenario {
  return { id: "scn-test", name: "Synthetic scenario", changes, edits };
}

export type EvaluateOver = {
  readonly plan?: Plan;
  readonly edits?: BudgetEdits;
  readonly options?: PlannerOptions;
  readonly data?: FactsData;
  readonly rules?: WithholdingRules | null;
};

/** evaluateScenario on baseline B with the synthetic data and no withholding rules, unless replaced. */
export function tryEvaluate(
  changes: readonly Change[],
  over: EvaluateOver = {},
): MoneyResult<ScenarioEvaluation, PlannerError> {
  return evaluateScenario(
    { data: over.data ?? plannerData(), withholdingRules: over.rules ?? null },
    over.plan ?? baselineB(),
    scenarioOf(changes, over.edits),
    over.options ?? optionsB(),
  );
}

/** The ok value of tryEvaluate. */
export function evaluate(changes: readonly Change[], over: EvaluateOver = {}): ScenarioEvaluation {
  return unwrap(tryEvaluate(changes, over));
}

// ---- Reading results ----

/** The one lending check with this rule (and subject); fails the test when there is not exactly one. */
export function check(
  ev: Evaluation,
  rule: LendingCheck["rule"],
  subject: string | null = null,
): LendingCheck {
  const found = ev.lending.filter((c) => c.rule === rule && c.subject === subject);
  const [only] = found;
  if (only === undefined || found.length > 1)
    throw new Error(`expected one ${rule} check, found ${String(found.length)}`);
  return only;
}

export function debtCost(ev: Evaluation, id: string): DebtCost {
  const found = ev.debts.find((d) => d.id === id);
  if (found === undefined) throw new Error(`no debt ${id} in the evaluation`);
  return found;
}

/** Status, reason, limit and actual of a check, without its sources. */
export function outcome(
  c: LendingCheck,
): Pick<LendingCheck, "status" | "reason" | "limit" | "actual"> {
  return { status: c.status, reason: c.reason, limit: c.limit, actual: c.actual };
}

export const UNKNOWN_FACT = {
  status: "unknown",
  reason: "unknown-fact",
  limit: null,
  actual: null,
} as const;
export const OTHER_DEBT = {
  status: "unknown",
  reason: "other-debt",
  limit: null,
  actual: null,
} as const;
export const NOT_APPLICABLE = {
  status: "not-applicable",
  reason: null,
  limit: null,
  actual: null,
} as const;

/** A `pass` or `fail` outcome with its limit and actual. */
export function decided(status: "pass" | "fail", limit: Money, actual: Money) {
  return { status, reason: null, limit, actual };
}

// ---- Expected debt costs, from the public API of src/loans (SPEC Rules › Debts, Stress test) ----

/** The loans schedule the SPEC names for a debt's term. */
export function scheduleOf(d: Debt): readonly ScheduleRow[] {
  return unwrap(
    d.term.kind === "months"
      ? amortisationSchedule({
          principal: d.balance,
          annualRate: d.annualRate,
          termMonths: d.term.months,
          amortisation: d.amortisation,
          feePerPayment: d.feePerPayment,
        })
      : scheduleFromPayment(d.balance, d.annualRate, d.term.payment, d.feePerPayment),
  );
}

/** The larger of balance and credit limit. */
export function lendingAmount(d: Debt): Money {
  return m(Math.max(d.balance, d.creditLimit ?? 0));
}

/** Row 1 payment + fee at the stressed rate on the lending amount, or null when a stress fact is unknown. */
export function expectedStressedCost(d: Debt, data: FactsData): Money | null {
  for (const id of NEEDED_FACTS["stress-test"])
    if (getFact(data.facts, id).label === "?") return null;
  const rateOf = (id: string): Rate => {
    const r = asRate(getFact(data.facts, id));
    if (!r.ok) throw new Error(`test setup: ${id} is not a rate`);
    return r.value;
  };
  const principal = lendingAmount(d);
  if (principal === 0) return m(0);
  const rows = unwrap(
    amortisationSchedule({
      principal,
      annualRate: maxRate(addRates(d.annualRate, rateOf(RATE_ADDITION)), rateOf(MINIMUM_RATE)),
      termMonths: d.term.kind === "months" ? d.term.months : scheduleOf(d).length,
      amortisation: d.amortisation,
      feePerPayment: d.feePerPayment,
    }),
  );
  return m((rows[0]?.payment ?? 0) + (rows[0]?.fee ?? 0));
}

/** The whole DebtCost the SPEC defines for a debt. */
export function expectedDebtCost(d: Debt, origin: DebtCost["origin"], data: FactsData): DebtCost {
  const rows = scheduleOf(d);
  const first = rows[0];
  const year = rows.slice(0, 12);
  return {
    id: d.id,
    label: d.label,
    origin,
    balance: d.balance,
    monthlyInterest: first?.interest ?? m(0),
    monthlyPrincipal: first?.principal ?? m(0),
    monthlyFee: first?.fee ?? m(0),
    monthlyCost: m((first?.payment ?? 0) + (first?.fee ?? 0)),
    firstYearInterest: sum(year.map((r) => r.interest)),
    firstYearPrincipal: sum(year.map((r) => r.principal)),
    firstYearFees: sum(year.map((r) => r.fee)),
    stressedMonthlyCost: expectedStressedCost(d, data),
  };
}

// ---- Arbitraries: small synthetic plans, changes, edits and options ----

const amountArb = (max: number): fc.Arbitrary<Money> =>
  fc.oneof({ weight: 1, arbitrary: fc.constant(0) }, { weight: 5, arbitrary: fc.nat(max) }).map(m);

/** A rate of 0–15 % in steps of 0.01 %. */
export const rateArb: fc.Arbitrary<Rate> = fc
  .oneof(fc.constantFrom(0, 500, 600, 601), fc.integer({ min: 0, max: 1500 }))
  .map(bpRate);

/** A card percent over the whole allowed range (T027), often exactly 0 or 100. */
const cardPercentArb: fc.Arbitrary<Rate> = fc
  .oneof(
    { weight: 1, arbitrary: fc.constantFrom(0, 10_000) },
    { weight: 5, arbitrary: fc.integer({ min: 0, max: 10_000 }) },
  )
  .map(bpRate);

const incomeArb = (id: string): fc.Arbitrary<Income> =>
  fc.oneof(
    amountArb(6_000_000).map((monthly) => netIncome(id, monthly)),
    fc.record({ monthly: amountArb(8_000_000), percent: cardPercentArb }).map(
      ({ monthly, percent }): Income => ({
        id,
        label: `income ${id}`,
        amount: { kind: "gross", monthly, card: { method: "percent", percent } },
      }),
    ),
  );

/** A baseline debt: a months term (with or without a credit limit), or a payment that clears the balance. */
export const debtArb = (id: string): fc.Arbitrary<Debt> =>
  fc
    .record({
      balance: amountArb(30_000_000),
      bp: fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 1500 })),
      amortisation: fc.constantFrom("annuity" as const, "serial" as const),
      months: fc.integer({ min: 1, max: 60 }),
      fee: amountArb(10_000),
      kind: fc.constantFrom("months" as const, "months" as const, "payment" as const),
      creditLimit: fc.option(amountArb(40_000_000)),
    })
    .map(({ balance, bp, amortisation, months, fee, kind, creditLimit }) => {
      const base = debt({ id, balance, annualRate: bpRate(bp), feePerPayment: fee });
      if (kind === "months") return { ...base, amortisation, term: { kind, months }, creditLimit };
      // A part of the balance plus the first interest at 20 % (above every generated rate), rounded
      // up: the debt clears within `months` rows, also after a set-rate change.
      const payment = Math.ceil(balance / months) + Math.ceil(balance / 60) + 1;
      return { ...base, amortisation: "annuity" as const, term: { kind, payment: m(payment) } };
    });

const listOf = <T>(prefix: string, max: number, item: (id: string) => fc.Arbitrary<T>) =>
  fc
    .nat(max)
    .chain((n) =>
      fc.tuple(...Array.from({ length: n }, (_, i) => item(`${prefix}-${String(i + 1)}`))),
    );

/** A valid synthetic baseline. */
export const planArb: fc.Arbitrary<Plan> = fc.record({
  incomes: listOf("inc", 3, incomeArb),
  debts: listOf("debt", 3, debtArb),
  fixedCosts: listOf("fc", 3, (id) =>
    amountArb(1_500_000).map((monthly) => ({ id, label: `cost ${id}`, monthly })),
  ),
  categories: fc
    .nat(5)
    .chain((months) =>
      listOf("cat", 4, (id) =>
        fc
          .array(amountArb(800_000), { minLength: months, maxLength: months })
          .map((pastMonthly) => ({ id, label: `category ${id}`, pastMonthly })),
      ),
    ),
  borrowers: listOf("b", 2, (id) =>
    fc
      .record({
        income: amountArb(80_000_000),
        other: fc.oneof(fc.constant(m(0)), amountArb(5_000_000)),
      })
      .map(({ income, other }) => ({ id, grossYearlyIncome: income, otherDebt: other })),
  ),
});

type Op = {
  pick: number;
  target: number;
  a: Money;
  b: Money;
  rate: Rate;
  months: number;
  flag: boolean;
};

const opArb: fc.Arbitrary<Op> = fc.record({
  pick: fc.nat(9),
  target: fc.nat(20),
  a: amountArb(30_000_000),
  b: amountArb(30_000_000),
  rate: rateArb,
  months: fc.integer({ min: 1, max: 60 }),
  flag: fc.boolean(),
});

/** Turns generated operations into changes that are valid for `plan`, in order. */
function changesFor(plan: Plan, ops: readonly Op[]): Change[] {
  const ids = {
    incomes: plan.incomes.map((x) => x.id),
    debts: plan.debts.map((x) => x.id),
    fixedCosts: plan.fixedCosts.map((x) => x.id),
    borrowers: plan.borrowers.map((x) => x.id),
  };
  const out: Change[] = [];
  ops.forEach(({ pick, target, a, b, rate, months, flag }, i) => {
    const existing = (list: string[]): string | undefined => list[target % (list.length || 1)];
    const take = (list: string[]): string | undefined => {
      const id = existing(list);
      if (id !== undefined) list.splice(list.indexOf(id), 1);
      return id;
    };
    const fresh = (list: string[]): string => {
      const id = `new-${String(i)}`;
      list.push(id);
      return id;
    };
    const small = m(Math.floor(a / 20));
    let id: string | undefined;
    switch (pick) {
      case 0:
        out.push({
          ...changeA({ id: fresh(ids.debts), principal: a, annualRate: rate, termMonths: months }),
          amortisation: flag ? "annuity" : "serial",
          propertyValue: target % 4 === 0 ? null : b,
          otherSecuredDebt: target % 3 === 0 ? small : m(0),
        });
        break;
      case 1:
        id = existing(ids.debts);
        if (id !== undefined) out.push({ kind: "set-rate", debtId: id, annualRate: rate });
        break;
      case 2:
        id = take(ids.debts);
        if (id !== undefined) out.push({ kind: "remove-debt", debtId: id });
        break;
      case 3:
        out.push({
          kind: "add-income",
          id: fresh(ids.incomes),
          label: "new income",
          grossMonthly: small,
          card: { method: "percent", percent: rate },
        });
        break;
      case 4:
        id = take(ids.incomes);
        if (id !== undefined) out.push({ kind: "remove-income", incomeId: id });
        break;
      case 5:
        out.push(addFixedCost(small, fresh(ids.fixedCosts)));
        break;
      case 6:
        id = existing(ids.fixedCosts);
        if (id !== undefined) out.push({ kind: "set-fixed-cost", fixedCostId: id, monthly: small });
        break;
      case 7:
        id = take(ids.fixedCosts);
        if (id !== undefined) out.push({ kind: "remove-fixed-cost", fixedCostId: id });
        break;
      case 8:
        id = flag ? existing(ids.borrowers) : fresh(ids.borrowers);
        if (id !== undefined)
          out.push({
            kind: "set-borrower",
            id,
            grossYearlyIncome: b,
            otherDebt: target % 2 === 0 ? small : m(0),
          });
        break;
      default:
        id = take(ids.borrowers);
        if (id !== undefined) out.push({ kind: "remove-borrower", borrowerId: id });
    }
  });
  return out;
}

const editsFor = (plan: Plan): fc.Arbitrary<BudgetEdits> =>
  fc
    .record({
      savings: fc.option(amountArb(2_000_000)),
      categories: fc.option(
        fc.tuple(...plan.categories.map(() => fc.option(amountArb(1_500_000), { freq: 2 }))),
      ),
    })
    .map(({ savings, categories }) => ({
      ...(savings === null ? {} : { savings }),
      ...(categories === null
        ? {}
        : {
            categories: Object.fromEntries(
              plan.categories.flatMap((c, i) => {
                const v = categories[i] ?? null;
                return v === null ? [] : [[c.id, v] as const];
              }),
            ),
          }),
    }));

export const optionsArb: fc.Arbitrary<PlannerOptions> = fc
  .record({
    savings: fc.oneof(
      amountArb(1_500_000).map((monthly) => ({ kind: "amount" as const, monthly })),
      fc.nat(5000).map((bp) => ({ kind: "percent" as const, percent: bpRate(bp) })),
    ),
    pastMonths: fc.integer({ min: 1, max: 6 }),
    finnmarkZone: fc.boolean(),
  })
  .map((o) => optionsB(o));

/** A generated case: a valid baseline, changes valid for it, edits of its categories, and options. */
export type Case = {
  readonly plan: Plan;
  readonly changes: readonly Change[];
  readonly edits: BudgetEdits;
  readonly options: PlannerOptions;
};

export const caseArb: fc.Arbitrary<Case> = planArb.chain((plan) =>
  fc.record({
    plan: fc.constant(plan),
    changes: fc.array(opArb, { maxLength: 6 }).map((ops) => changesFor(plan, ops)),
    edits: editsFor(plan),
    options: optionsArb,
  }),
);

/** Lending facts made unknown: usually none, otherwise any subset. */
export const unknownFactsArb: fc.Arbitrary<string[]> = fc.oneof(
  fc.constant<string[]>([]),
  fc.subarray([...LENDING_FACTS]),
);
