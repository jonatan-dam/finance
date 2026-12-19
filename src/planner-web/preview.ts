// The JSON routes of the preview panel (SPEC § Interactive pages, Routes; T039). They run the checks of
// `edits` and `change-add` in the same order and answer with a `PreviewResponse`. They never write: no
// call to `create`, `update` or `remove` is made in this file.

import {
  evaluateScenario,
  parseScenario,
  type Plan,
  type Scenario,
  type ScenarioEvaluation,
  serialiseScenario,
} from "../planner/index.js";
import { FieldReader, isChangeKind, readChange, readPositiveInteger } from "./change-fields.js";
import { describeBaselineProblem, describePlannerProblem } from "./describe.js";
import { sameEdits, wireLive } from "./live.js";
import type { Reply } from "./pages.js";
import { resultResponse } from "./preview-wire.js";
import type { FieldError } from "./rules.js";
import { listed, readEdits, type Visit } from "./scenarios.js";
import { calculated, loadState, type BaselineProblem } from "./state.js";
import type { LogEvent, PlannerWebDeps, RepositoryError, RouteName } from "./types.js";
import type { PreviewResponse, RefusedReason, WireFieldError, WireLive } from "./wire.js";

const JSON_TYPE = { "content-type": "application/json; charset=utf-8" };

export type PreviewRoute = Extract<RouteName, "evaluation" | "preview-edits" | "preview-change">;

export function isPreviewRoute(name: RouteName | "unmatched"): name is PreviewRoute {
  return name === "evaluation" || name === "preview-edits" || name === "preview-change";
}

export function jsonReply(
  status: number,
  body: PreviewResponse,
  event: LogEvent | null = null,
): Reply {
  return { status, headers: JSON_TYPE, body: JSON.stringify(body), event };
}

export function refusedReply(
  status: number,
  reason: RefusedReason,
  event: LogEvent | null = null,
): Reply {
  return jsonReply(status, { kind: "refused", reason }, event);
}

/** A step that goes on with a value, or the reply that ends the request. */
type Step<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reply: Reply };
const go = <T>(value: T): Step<T> => ({ ok: true, value });
const stop = <T>(reply: Reply): Step<T> => ({ ok: false, reply });

function repositoryRefusal({ kind }: RepositoryError): Reply {
  if (kind === "not-found") return refusedReply(404, "not-found");
  return refusedReply(500, "internal", kind === "storage" ? "storage-error" : "internal-error");
}

const baselineReply = (status: number, problem: BaselineProblem): Reply =>
  jsonReply(
    status,
    { kind: "baseline-error", lines: describeBaselineProblem(problem) },
    "baseline-error",
  );

// ---- Field errors ----

/** The form field of each property of a change that `parseScenario` may name. */
const CHANGE_FIELDS: Readonly<Record<string, string>> = {
  label: "label",
  principal: "principal",
  annualRate: "rate",
  amortisation: "amortisation",
  termMonths: "term_months",
  feePerPayment: "fee",
  propertyValue: "property_value",
  otherSecuredDebt: "other_secured_debt",
  grossMonthly: "gross_monthly",
  card: "card_method",
  monthly: "monthly",
  grossYearlyIncome: "gross_yearly",
  otherDebt: "other_debt",
  debtId: "target",
  incomeId: "target",
  fixedCostId: "target",
  borrowerId: "target",
};

/** The form field that a document path is about; the path itself when no field is. */
function formField(path: string): string {
  const change = /^changes\.\d+\.([A-Za-z]+)/.exec(path);
  if (change?.[1] !== undefined) return CHANGE_FIELDS[change[1]] ?? path;
  if (path === "edits.savings") return "savings";
  const category = /^edits\.categories\.(.+)$/.exec(path);
  return category?.[1] === undefined ? path : `category.${category[1]}`;
}

/** The form's rule text for each field; never the typed value. */
const fieldErrors = (errors: readonly FieldError[]): Reply =>
  jsonReply(422, {
    kind: "field-errors",
    errors: errors.map(({ field, rule }): WireFieldError => ({ field, message: rule })),
  });

/** The scenario as it would be stored and read back, or the field errors of what would not read back. */
function readBack(scenario: Scenario): Step<Scenario> {
  const parsed = parseScenario(serialiseScenario(scenario));
  if (parsed.ok) return go(parsed.value);
  return stop(
    fieldErrors(
      parsed.error.map(({ path, message }) => ({ field: formField(path), rule: message })),
    ),
  );
}

// ---- Steps ----

type Found = { readonly revision: number; readonly scenario: Scenario };

/** The stored scenario: 404, then for a preview the revision (422, 409), then readable (422). */
async function find(visit: Visit, withRevision: boolean): Promise<Step<Found>> {
  const got = await visit.deps.scenarios.get(visit.id);
  if (!got.ok) return stop(repositoryRefusal(got.error));
  const { record, scenario } = listed(got.value);
  if (withRevision) {
    const revision = readPositiveInteger(visit.field("revision"));
    if (revision === undefined) return stop(refusedReply(422, "revision"));
    if (revision !== record.revision) return stop(refusedReply(409, "conflict"));
  }
  if (scenario === null) return stop(refusedReply(422, "unreadable"));
  return go({ revision: record.revision, scenario });
}

/** The planner's answer for `scenario`: a result, with `live` if asked for, or the compare page's planner line. */
function evaluate(
  deps: PlannerWebDeps,
  revision: number,
  plan: Plan,
  scenario: Scenario,
  live?: (evaluation: ScenarioEvaluation) => WireLive,
): Reply {
  const evaluated = calculated(() => evaluateScenario(deps.context, plan, scenario, deps.options));
  if (!evaluated.ok)
    return jsonReply(200, {
      kind: "planner-error",
      revision,
      lines: [describePlannerProblem(evaluated.error)],
    });
  const result = resultResponse(revision, evaluated.value);
  return jsonReply(200, live === undefined ? result : { ...result, live: live(evaluated.value) });
}

// ---- Routes ----

async function evaluation(visit: Visit): Promise<Reply> {
  const found = await find(visit, false);
  if (!found.ok) return found.reply;
  const { revision, scenario } = found.value;
  const { baseline } = await loadState(visit.deps, scenario);
  if (!baseline.ok) return baselineReply(200, baseline.error);
  return evaluate(visit.deps, revision, baseline.value, scenario);
}

async function previewEdits(visit: Visit): Promise<Reply> {
  const found = await find(visit, true);
  if (!found.ok) return found.reply;
  const { revision, scenario } = found.value;
  const { baseline } = await loadState(visit.deps, scenario);
  if (!baseline.ok) return baselineReply(422, baseline.error);
  const read = new FieldReader(visit.field);
  const edits = readEdits(read, baseline.value);
  if (read.errors.length > 0) return fieldErrors(read.errors);
  const next = readBack({ ...scenario, edits });
  if (!next.ok) return next.reply;
  const saved = sameEdits(scenario.edits, next.value.edits);
  return evaluate(visit.deps, revision, baseline.value, next.value, (evaluated) =>
    wireLive(baseline.value, evaluated, saved),
  );
}

async function previewChange(visit: Visit): Promise<Reply> {
  const found = await find(visit, true);
  if (!found.ok) return found.reply;
  const { revision, scenario } = found.value;
  const { baseline, changed } = await loadState(visit.deps, scenario);
  if (!baseline.ok) return baselineReply(422, baseline.error);
  if (changed?.ok !== true) {
    const lines = changed === null ? [] : [describePlannerProblem(changed.error)];
    return jsonReply(422, { kind: "planner-error", revision, lines });
  }
  const kind = visit.field("kind");
  if (!isChangeKind(kind))
    return fieldErrors([{ field: "kind", rule: "must be one of the kinds of change" }]);
  const read = new FieldReader(visit.field);
  const change = readChange(kind, read, changed.value, baseline.value, scenario.changes);
  if (change === undefined) return fieldErrors(read.errors);
  const next = readBack({ ...scenario, changes: [...scenario.changes, change] });
  return next.ok ? evaluate(visit.deps, revision, baseline.value, next.value) : next.reply;
}

export const PREVIEW_ROUTES: Readonly<Record<PreviewRoute, (visit: Visit) => Promise<Reply>>> = {
  evaluation,
  "preview-edits": previewEdits,
  "preview-change": previewChange,
};
