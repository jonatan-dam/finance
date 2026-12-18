// The compare page (SPEC § Pages, compare; plan D12, D13). Every amount is the planner's own; a row only
// puts the two sides and the planner's difference next to each other.

import type { Money } from "../core/index.js";
import {
  type BudgetLine,
  type DeductionEstimate,
  type Difference,
  type Evaluation,
  evaluateScenario,
  type LendingCheck,
  type Plan,
  type Scenario,
  type ScenarioEvaluation,
  type Source,
} from "../planner/index.js";
import { CHANGE_FORMS, CHANGE_KINDS, type FieldText } from "./change-fields.js";
import { describeChange, describePlannerProblem } from "./describe.js";
import { formatAmount, formatKroner, formatMoney, formatMoneyDifference } from "./format.js";
import { type Html, html, NOTHING } from "./html.js";
import {
  baselineProblem,
  DISCLAIMER,
  errorList,
  pageReply,
  postForm,
  previewPanel,
  problemLines,
  type Reply,
  textField,
} from "./pages.js";
import { scenarioPath } from "./routes.js";
import type { FieldError } from "./rules.js";
import { baselineEvent, calculated, type PageState } from "./state.js";
import { summaryBand } from "./summary.js";
import type { PlannerWebDeps, RouteName, ScenarioRecord } from "./types.js";

/** A refused write that shows the compare page again: its form gets the typed text back. */
export type Refused = {
  readonly route: RouteName;
  readonly typed: FieldText;
  readonly errors: readonly FieldError[];
};

// ---- Tables of amounts ----

const EMPTY_CELL = html`<td></td>`;

const amountText = (amount: Money | null): string => (amount === null ? "-" : formatMoney(amount));

/** The same in whole kroner, for the edits form's overview and the preview (SPEC § Scenario page). */
export const kronerText = (amount: Money | null): string =>
  amount === null ? "-" : formatKroner(amount);

/** One amount, or an empty cell when the side does not have it. */
function cell(path: string, amount: Money | null | undefined, edited = false): Html {
  if (amount === undefined) return EMPTY_CELL;
  const mark = edited ? html` data-edited="true"` : NOTHING;
  const note = edited ? html` <span class="note">edited</span>` : NOTHING;
  return html`<td class="amount"><span data-value="${path}"${mark}>${amountText(amount)}</span>${note}</td>`;
}

/** One of the planner's differences with its sign, or an empty cell when there is none. */
const differenceCell = (path: string, amount: Money | undefined): Html =>
  amount === undefined
    ? EMPTY_CELL
    : html`<td class="amount"><span data-value="difference.${path}">${formatMoneyDifference(amount)}</span></td>`;

/** A row with the cells of the three columns. */
const row = (heading: string, cells: readonly Html[]): Html =>
  html`<tr><th scope="row">${heading}</th>${cells}</tr>`;

/** A table in its own box, which scrolls sideways on a narrow screen. */
const scrolling = (table: Html): Html => html`<div class="table-scroll">${table}</div>`;

const COMPARE_HEAD = html`<thead><tr><td></td><th scope="col">Baseline</th><th scope="col">Scenario</th><th scope="col">Difference</th></tr></thead>`;

/** A closed section that opens without scripts. Never put a form or an error message inside. */
const collapsible = (summary: string, content: Html): Html =>
  html`<details><summary>${summary}</summary>${content}</details>`;

/** One of the full tables; its name is the section's `summary`, so the table itself has no caption. */
const fullTable = (name: string, rows: readonly Html[]): Html =>
  collapsible(
    name,
    scrolling(html`<table aria-label="${name}">${COMPARE_HEAD}<tbody>${rows}</tbody></table>`),
  );

export type Pair<T> = {
  readonly key: string;
  readonly baseline: T | undefined;
  readonly scenario: T | undefined;
};

/** The items of both sides by key: those of the baseline in order, then those only the scenario has. */
export function pairs<T>(
  baseline: readonly T[],
  scenario: readonly T[],
  keyOf: (item: T) => string,
): readonly Pair<T>[] {
  const before = new Map(baseline.map((item) => [keyOf(item), item]));
  const after = new Map(scenario.map((item) => [keyOf(item), item]));
  return [...new Set([...before.keys(), ...after.keys()])].map((key) => ({
    key,
    baseline: before.get(key),
    scenario: after.get(key),
  }));
}

/** One row for each amount of each item. No item has a difference of its own in the planner's result. */
function itemRows<K extends string, T extends Readonly<Record<K, Money | null>>>(
  collection: string,
  captions: Readonly<Record<K, string>>,
  baseline: readonly (T & { readonly id: string; readonly label: string })[],
  scenario: readonly (T & { readonly id: string; readonly label: string })[],
): readonly Html[] {
  const fields = Object.keys(captions) as K[];
  return pairs(baseline, scenario, ({ id }) => id).flatMap((pair) => {
    const label = (pair.scenario ?? pair.baseline)?.label ?? pair.key;
    return fields.map((field) => {
      const path = `${collection}.${pair.key}.${field}`;
      return row(`${label}: ${captions[field]}`, [
        cell(`baseline.${path}`, pair.baseline?.[field]),
        cell(`scenario.${path}`, pair.scenario?.[field]),
        EMPTY_CELL,
      ]);
    });
  });
}

const INCOME_AMOUNTS = { gross: "before tax", withholding: "tax withheld", net: "after tax" };
const DEBT_AMOUNTS = {
  balance: "balance",
  monthlyInterest: "interest a month",
  monthlyPrincipal: "principal a month",
  monthlyFee: "fee a month",
  monthlyCost: "cost a month",
  firstYearInterest: "interest the first year",
  firstYearPrincipal: "principal the first year",
  firstYearFees: "fees the first year",
  stressedMonthlyCost: "cost a month at the stressed rate",
};

function totalRow(
  caption: string,
  field: "netIncome" | "fixedCostsTotal" | "debtCostsTotal" | "firstYearInterestTotal",
  { baseline, scenario, difference }: ScenarioEvaluation,
): Html {
  return row(caption, [
    cell(`baseline.${field}`, baseline[field]),
    cell(`scenario.${field}`, scenario[field]),
    differenceCell(field, difference[field]),
  ]);
}

function budgetRow(
  caption: string,
  field: "available" | "unallocated" | "shortfall",
  { baseline, scenario, difference }: ScenarioEvaluation,
): Html {
  return row(caption, [
    cell(`baseline.budget.${field}`, baseline.budget[field]),
    cell(`scenario.budget.${field}`, scenario.budget[field]),
    differenceCell(field, difference[field]),
  ]);
}

/** The amount and the past average of a budget line; `difference` is the cell of the amount. */
function budgetLineRows(
  path: string,
  baseline: BudgetLine | undefined,
  scenario: BudgetLine | undefined,
  difference: Html,
): readonly Html[] {
  const label = (scenario ?? baseline)?.label ?? path;
  return [
    row(label, [
      cell(`baseline.budget.${path}.amount`, baseline?.amount, baseline?.edited),
      cell(`scenario.budget.${path}.amount`, scenario?.amount, scenario?.edited),
      difference,
    ]),
    row(`${label}: past average`, [
      cell(`baseline.budget.${path}.pastAverage`, baseline?.pastAverage),
      cell(`scenario.budget.${path}.pastAverage`, scenario?.pastAverage),
      EMPTY_CELL,
    ]),
  ];
}

function categoryRows(baseline: Evaluation, scenario: Evaluation, difference: Difference) {
  const changes = new Map(difference.categories.map(({ id, amount }) => [id, amount]));
  return pairs(baseline.budget.categories, scenario.budget.categories, ({ id }) => id).flatMap(
    (pair) =>
      budgetLineRows(
        `categories.${pair.key}`,
        pair.baseline,
        pair.scenario,
        differenceCell(`categories.${pair.key}.amount`, changes.get(pair.key)),
      ),
  );
}

// ---- Lending checks and the deduction ----

const sourceList = (sources: readonly Source[]): Html =>
  html`<ul>${sources.map(({ ref, label }) => html`<li>${ref} [${label}]</li>`)}</ul>`;

/** A check on both sides. The summary names it with each side's status, so a failed check is always visible. */
function lendingSection({ key, baseline, scenario }: Pair<LendingCheck>): Html {
  const subject = (scenario ?? baseline)?.subject ?? null;
  const rule = (scenario ?? baseline)?.rule ?? "";
  const textRow = (heading: string, text: (check: LendingCheck) => Html | string): Html =>
    row(
      heading,
      [baseline, scenario, undefined].map((check) =>
        check === undefined ? EMPTY_CELL : html`<td>${text(check)}</td>`,
      ),
    );
  const amountRow = (heading: string, field: "limit" | "actual"): Html =>
    row(heading, [
      cell(`baseline.lending.${key}.${field}`, baseline?.[field]),
      cell(`scenario.lending.${key}.${field}`, scenario?.[field]),
      EMPTY_CELL,
    ]);
  const status = (side: string, check: LendingCheck | undefined): string =>
    check === undefined ? "" : ` ${side}: ${check.status}.`;
  const name = subject === null ? rule : `${rule}: ${subject}`;
  const rows = [
    textRow("Status", (check) => check.status),
    textRow("Reason", (check) => check.reason ?? ""),
    amountRow("Limit", "limit"),
    amountRow("Actual", "actual"),
    textRow("Sources", (check) => sourceList(check.sources)),
  ];
  return collapsible(
    `${name}.${status("Baseline", baseline)}${status("Scenario", scenario)}`,
    scrolling(
      html`<table><caption>Result of the check</caption>${COMPARE_HEAD}<tbody>${rows}</tbody></table>`,
    ),
  );
}

export const lendingKey = ({ rule, subject }: LendingCheck): string =>
  subject === null ? rule : `${rule}.${subject}`;

function deductionSection(estimate: DeductionEstimate): Html {
  const amount =
    estimate.status === "estimate"
      ? html`<span data-value="interestDeduction.yearly">${formatKroner(estimate.yearly)}</span>`
      : html`<span>unknown</span>`;
  return html`<section><h2>Interest deduction</h2><p>Less tax a year, estimated: ${amount}</p>${sourceList(estimate.sources)}</section>`;
}

/** The parts after the forms for the changes and the budget: the full tables, the checks and the deduction. */
function details(evaluation: ScenarioEvaluation): Html {
  const { baseline, scenario, difference, interestDeduction } = evaluation;
  const incomes = itemRows("incomes", INCOME_AMOUNTS, baseline.incomes, scenario.incomes);
  const debts = itemRows("debts", DEBT_AMOUNTS, baseline.debts, scenario.debts);
  const checks = pairs(baseline.lending, scenario.lending, lendingKey).map(lendingSection);
  const savings = budgetLineRows(
    "savings",
    baseline.budget.savings,
    scenario.budget.savings,
    differenceCell("savings", difference.savings),
  );
  return html`<section><h2>Full tables</h2>
${fullTable("Budget a month", [
  totalRow("Income after tax", "netIncome", evaluation),
  totalRow("Fixed costs", "fixedCostsTotal", evaluation),
  totalRow("Debt costs", "debtCostsTotal", evaluation),
  budgetRow("Available", "available", evaluation),
  ...savings,
  ...categoryRows(baseline, scenario, difference),
  budgetRow("Not allocated", "unallocated", evaluation),
  budgetRow("Shortfall", "shortfall", evaluation),
])}
${fullTable("Incomes a month", incomes)}
${fullTable("Debts", [...debts, totalRow("Interest the first year, all debts", "firstYearInterestTotal", evaluation)])}
</section>
<section><h2>Lending checks</h2>${checks}</section>
${deductionSection(interestDeduction)}`;
}

// ---- Changes and forms ----

function changeList(
  csrf: string,
  { id, revision }: ScenarioRecord,
  { changes }: Scenario,
  canAdd: boolean,
): Html {
  const last = changes.length - 1;
  const items = changes.map((change, n) => {
    const path = scenarioPath(id, `/changes/${String(n)}`);
    const button = (direction: string, text: string): Html =>
      html`<button name="direction" value="${direction}">${text}</button>`;
    const up = n === 0 ? NOTHING : button("up", "Up");
    const down = n === last ? NOTHING : button("down", "Down");
    const move =
      last === 0 ? NOTHING : postForm(`${path}/move`, csrf, revision, html`${up}${down}`, "inline");
    const remove = postForm(
      `${path}/delete`,
      csrf,
      revision,
      html`<button>Delete</button>`,
      "inline",
    );
    return html`<li><p>${describeChange(change)}</p>${move}${remove}</li>`;
  });
  const links = CHANGE_KINDS.map(
    (kind) =>
      html`<li><a href="${scenarioPath(id, `/changes/new?kind=${kind}`)}">${CHANGE_FORMS[kind].title}</a></li>`,
  );
  const add = canAdd ? html`<h3>New change</h3><ul>${links}</ul>` : NOTHING;
  return html`<section><h2>Changes</h2><ol>${items}</ol>${add}</section>`;
}

/** One line for savings and each category: the typed text or the locked value, and the planner's amounts. */
function editsForm(
  csrf: string,
  { id, revision }: ScenarioRecord,
  { edits }: Scenario,
  plan: Plan,
  evaluation: ScenarioEvaluation | null,
  typed: FieldText | null,
): Html {
  const budget = evaluation?.scenario.budget;
  const locked = new Map(Object.entries(edits.categories ?? {}));
  const line = (
    name: string,
    label: string,
    value: Money | undefined,
    shown: BudgetLine | undefined,
  ): Html => {
    const text = typed?.(name) ?? (value === undefined ? "" : formatAmount(value));
    // Never the `value`: an untouched field has to be posted as empty, so that it locks nothing.
    const suggestion =
      shown === undefined || shown.edited
        ? NOTHING
        : html` placeholder="${formatKroner(shown.amount)}"`;
    const amounts =
      shown === undefined
        ? NOTHING
        : html`<td class="amount">${kronerText(shown.amount)}</td><td class="amount">${kronerText(shown.pastAverage)}</td>`;
    return html`<tr><th scope="row"><label for="edit-${name}">${label}</label></th><td><input type="text" id="edit-${name}" name="${name}" value="${text}"${suggestion} autocomplete="off"></td>${amounts}</tr>`;
  };
  const lines = [
    line("savings", "Savings", edits.savings, budget?.savings),
    ...plan.categories.map((category) =>
      line(
        `category.${category.id}`,
        category.label,
        locked.get(category.id),
        budget?.categories.find((c) => c.id === category.id),
      ),
    ),
  ];
  const headings =
    budget === undefined
      ? NOTHING
      : html`<th scope="col">In the scenario</th><th scope="col">Past average</th>`;
  const table = scrolling(
    html`<table><thead><tr><td></td><th scope="col">Your amount (kr)</th>${headings}</tr></thead><tbody>${lines}</tbody></table>`,
  );
  const fields = html`${table}<button>Save amounts</button>`;
  const preview = scenarioPath(id, "/preview/edits");
  const form = postForm(scenarioPath(id, "/edits"), csrf, revision, fields, "stacked", preview);
  return html`<section><h2>Edit the budget</h2><p>An amount you fill in is kept. An empty field follows the suggestion, shown in grey. Suggestions are updated when you save.</p>${form}</section>
${previewPanel(id)}`;
}

function nameForms(
  csrf: string,
  { id, revision }: ScenarioRecord,
  { name }: Scenario,
  typedIn: (route: RouteName) => FieldText | null,
): Html {
  const field = (route: RouteName): Html =>
    textField("name", "Name", typedIn(route)?.("name") ?? name);
  const rename = html`${field("rename")}<button>Rename</button>`;
  const duplicate = html`${field("duplicate")}<button>Duplicate</button>`;
  return html`<section><h2>Rename</h2>${postForm(scenarioPath(id, "/rename"), csrf, revision, rename)}</section>
<section><h2>Duplicate</h2>${postForm(scenarioPath(id, "/duplicate"), csrf, null, duplicate)}</section>
<p><a href="${scenarioPath(id, "/delete")}">Delete this scenario</a></p>`;
}

/** The scenario next to the baseline, with every form that works in this state. */
export function comparePage(
  deps: PlannerWebDeps,
  csrf: string,
  record: ScenarioRecord,
  scenario: Scenario,
  { baseline, changed }: PageState,
  refused: Refused | null,
): Reply {
  const typedIn = (route: RouteName): FieldText | null =>
    refused?.route === route ? refused.typed : null;
  let top = NOTHING;
  let edits = NOTHING;
  let rest = NOTHING;
  if (baseline.ok) {
    const plan = baseline.value;
    const evaluated = calculated(() =>
      evaluateScenario(deps.context, plan, scenario, deps.options),
    );
    if (evaluated.ok) {
      top = summaryBand(evaluated.value);
      rest = details(evaluated.value);
    } else top = problemLines([describePlannerProblem(evaluated.error)]);
    const evaluation = evaluated.ok ? evaluated.value : null;
    edits = editsForm(csrf, record, scenario, plan, evaluation, typedIn("edits"));
  } else top = baselineProblem(baseline.error);
  const body = html`<p class="note">${DISCLAIMER}</p>
${errorList(refused?.errors ?? null)}
${top}
${changeList(csrf, record, scenario, changed?.ok === true)}
${edits}
${rest}
${nameForms(csrf, record, scenario, typedIn)}
<p><a href="/">All scenarios</a></p>`;
  return pageReply(
    refused === null ? 200 : 422,
    scenario.name,
    csrf,
    body,
    baselineEvent(baseline),
    baseline.ok,
  );
}
