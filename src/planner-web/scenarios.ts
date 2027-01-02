// The work of each route behind the session (SPEC § Routes, Handler rules). The pipeline has already
// checked the host, path, session, body and CSRF token.

import type { MoneyResult } from "../core/index.js";
import {
  type BudgetEdits,
  type Change,
  type Plan,
  parseScenario,
  type Scenario,
  serialiseScenario,
} from "../planner/index.js";
import {
  FieldReader,
  type FieldText,
  isChangeKind,
  readChange,
  readPositiveInteger,
} from "./change-fields.js";
import { comparePage } from "./compare.js";
import { describeBaselineProblem, describePlannerProblem } from "./describe.js";
import { SCENARIO_ID_ATTEMPTS } from "./limits.js";
import {
  changeFormPage,
  confirmDeletePage,
  conflictPage,
  internalError,
  type Listed,
  listPage,
  messagePage,
  noChangeFormPage,
  notFound,
  problemLines,
  redirect,
  type Reply,
  unreadablePage,
} from "./pages.js";
import { scenarioPath } from "./routes.js";
import { fail, type FieldError, ok } from "./rules.js";
import { baselineEvent, loadBaseline, loadState, type PageState } from "./state.js";
import type { PlannerWebDeps, RepositoryError, RouteName, ScenarioRecord } from "./types.js";

/** One request to a scenario route, past every check of the pipeline. */
export type Visit = {
  readonly deps: PlannerWebDeps;
  readonly route: RouteName;
  readonly csrf: string;
  /** The scenario id and the change index in the path. */
  readonly id: string;
  readonly index: number;
  readonly query: FieldText;
  readonly field: FieldText;
};

/** A value to go on with, or the reply that ends the request. */
type Step<T> = MoneyResult<T, Reply>;
/** A stored scenario that can be read. */
type Found = { readonly record: ScenarioRecord; readonly scenario: Scenario };

const SCENARIO_ID_BYTES = 8;

// ---- Reading ----

function repositoryFailure({ csrf, id }: Visit, { kind }: RepositoryError): Reply {
  switch (kind) {
    case "not-found":
      return notFound(csrf);
    case "revision-conflict":
      return conflictPage(csrf, id);
    case "storage":
      return messagePage(500, "Error", "The scenarios are not available.", csrf, "storage-error");
    case "already-exists":
      return internalError(csrf);
  }
}

/** The scenario in a record; null when it is unreadable or has another id than its record. */
export function listed(record: ScenarioRecord): Listed {
  const parsed = parseScenario(record.document);
  const scenario = parsed.ok && parsed.value.id === record.id ? parsed.value : null;
  return { record, scenario };
}

async function find(visit: Visit): Promise<Step<Listed>> {
  const got = await visit.deps.scenarios.get(visit.id);
  return got.ok ? ok(listed(got.value)) : fail(repositoryFailure(visit, got.error));
}

// ---- Refusing ----

/** The compare page with what was wrong; `state` when the request has already loaded it. */
async function refuse(
  { deps, route, csrf, field }: Visit,
  { record, scenario }: Listed,
  errors: readonly FieldError[],
  state?: PageState,
): Promise<Reply> {
  if (scenario === null) return unreadablePage(csrf, record.id, 422);
  const shown = state ?? (await loadState(deps, scenario));
  return comparePage(deps, csrf, record, scenario, shown, { route, typed: field, errors });
}

/** `change-add` gives its own form back when there is one for the posted kind. */
async function refuseChange(
  visit: Visit,
  found: Listed,
  errors: readonly FieldError[],
  loaded?: PageState,
): Promise<Reply> {
  const { deps, csrf, field } = visit;
  const kind = field("kind");
  if (found.scenario === null || !isChangeKind(kind)) return refuse(visit, found, errors, loaded);
  const state = loaded ?? (await loadState(deps, found.scenario));
  if (state.changed?.ok !== true) return refuse(visit, found, errors, state);
  return changeFormPage(csrf, found.record, kind, state.changed.value, { typed: field, errors });
}

const BAD_REVISION: FieldError = { field: "revision", rule: "must be a whole number, 1 or more" };

/** The record of a write with its revision checked: 404, then 422, then 409. */
async function findForWrite(visit: Visit): Promise<Step<Listed>> {
  const found = await find(visit);
  if (!found.ok) return found;
  const revision = readPositiveInteger(visit.field("revision"));
  if (revision === undefined) {
    const { route, csrf } = visit;
    if (route === "delete") return fail(confirmDeletePage(csrf, found.value, [BAD_REVISION]));
    const refusal = route === "change-add" ? refuseChange : refuse;
    return fail(await refusal(visit, found.value, [BAD_REVISION]));
  }
  if (revision !== found.value.record.revision) return fail(conflictPage(visit.csrf, visit.id));
  return found;
}

function readable({ csrf }: Visit, { record, scenario }: Listed): Step<Found> {
  return scenario === null ? fail(unreadablePage(csrf, record.id, 422)) : ok({ record, scenario });
}

/** A scenario to change: the stored revision is the posted one and the document can be read. */
async function findToChange(visit: Visit): Promise<Step<Found>> {
  const found = await findForWrite(visit);
  return found.ok ? readable(visit, found.value) : found;
}

// ---- Writing ----

/** The document to save, once the planner can read it back. */
function checkedDocument(scenario: Scenario): MoneyResult<unknown, readonly FieldError[]> {
  const document = serialiseScenario(scenario);
  const parsed = parseScenario(document);
  return parsed.ok
    ? ok(document)
    : fail(parsed.error.map(({ path, message }) => ({ field: path, rule: message })));
}

async function save(
  visit: Visit,
  found: Found,
  scenario: Scenario,
  state?: PageState,
): Promise<Reply> {
  const document = checkedDocument(scenario);
  if (!document.ok) return refuse(visit, found, document.error, state);
  const { id, revision } = found.record;
  const saved = await visit.deps.scenarios.update(id, revision, document.value);
  return saved.ok ? redirect(scenarioPath(id)) : repositoryFailure(visit, saved.error);
}

/** Saves `content` under a new id; draws another one while the id is taken. */
async function saveNew(
  visit: Visit,
  content: Omit<Scenario, "id">,
  refusal: (errors: readonly FieldError[]) => Promise<Reply>,
): Promise<Reply> {
  const { scenarios, randomBytes } = visit.deps;
  for (let attempt = 0; attempt < SCENARIO_ID_ATTEMPTS; attempt += 1) {
    const id = `scn-${Buffer.from(randomBytes(SCENARIO_ID_BYTES)).toString("hex")}`;
    const document = checkedDocument({ ...content, id });
    if (!document.ok) return refusal(document.error);
    const saved = await scenarios.create(id, document.value);
    if (saved.ok) return redirect(scenarioPath(id));
    if (saved.error.kind !== "already-exists") return repositoryFailure(visit, saved.error);
  }
  return internalError(visit.csrf);
}

// ---- List, create and delete ----

async function list(
  visit: Visit,
  refused: { readonly name: string; readonly errors: readonly FieldError[] } | null = null,
): Promise<Reply> {
  const { deps, csrf } = visit;
  const records = await deps.scenarios.list();
  if (!records.ok) return repositoryFailure(visit, records.error);
  return listPage(csrf, records.value.map(listed), await loadBaseline(deps), refused);
}

async function create(visit: Visit): Promise<Reply> {
  const read = new FieldReader(visit.field);
  const name = read.label("name");
  const refusal = (errors: readonly FieldError[]): Promise<Reply> =>
    list(visit, { name: visit.field("name"), errors });
  if (name === undefined) return refusal(read.errors);
  return saveNew(visit, { name, changes: [], edits: {} }, refusal);
}

async function confirmDelete(visit: Visit): Promise<Reply> {
  const found = await find(visit);
  return found.ok ? confirmDeletePage(visit.csrf, found.value, null) : found.error;
}

async function remove(visit: Visit): Promise<Reply> {
  const found = await findForWrite(visit);
  if (!found.ok) return found.error;
  const { id, revision } = found.value.record;
  const removed = await visit.deps.scenarios.remove(id, revision);
  return removed.ok ? redirect("/") : repositoryFailure(visit, removed.error);
}

// ---- Show, rename, duplicate and edits ----

async function show(visit: Visit): Promise<Reply> {
  const { deps, csrf } = visit;
  const found = await find(visit);
  if (!found.ok) return found.error;
  const { record, scenario } = found.value;
  if (scenario === null) return unreadablePage(csrf, record.id, 200);
  return comparePage(deps, csrf, record, scenario, await loadState(deps, scenario), null);
}

async function rename(visit: Visit): Promise<Reply> {
  const found = await findToChange(visit);
  if (!found.ok) return found.error;
  const read = new FieldReader(visit.field);
  const name = read.label("name");
  if (name === undefined) return refuse(visit, found.value, read.errors);
  return save(visit, found.value, { ...found.value.scenario, name });
}

async function duplicate(visit: Visit): Promise<Reply> {
  const stored = await find(visit);
  if (!stored.ok) return stored.error;
  const found = readable(visit, stored.value);
  if (!found.ok) return found.error;
  const read = new FieldReader(visit.field);
  const name = read.label("name");
  const refusal = (errors: readonly FieldError[]): Promise<Reply> =>
    refuse(visit, found.value, errors);
  if (name === undefined) return refusal(read.errors);
  const { changes, edits } = found.value.scenario;
  return saveNew(visit, { name, changes, edits }, refusal);
}

/** The filled fields of savings and the baseline's categories; an empty field is not locked. */
export function readEdits(read: FieldReader, { categories }: Plan): BudgetEdits {
  const savings = read.isEmpty("savings") ? undefined : read.money("savings");
  const locked = categories.flatMap(({ id }) => {
    const field = `category.${id}`;
    const amount = read.isEmpty(field) ? undefined : read.money(field);
    return amount === undefined ? [] : [[id, amount] as const];
  });
  return {
    ...(savings === undefined ? {} : { savings }),
    ...(locked.length === 0 ? {} : { categories: Object.fromEntries(locked) }),
  };
}

async function saveEdits(visit: Visit): Promise<Reply> {
  const found = await findToChange(visit);
  if (!found.ok) return found.error;
  const { scenario } = found.value;
  const state = await loadState(visit.deps, scenario);
  if (!state.baseline.ok) return refuse(visit, found.value, [], state);
  const read = new FieldReader(visit.field);
  const edits = readEdits(read, state.baseline.value);
  if (read.errors.length > 0) return refuse(visit, found.value, read.errors, state);
  return save(visit, found.value, { ...scenario, edits }, state);
}

// ---- Changes ----

async function changeForm(visit: Visit): Promise<Reply> {
  const { deps, csrf, query } = visit;
  const found = await find(visit);
  if (!found.ok) return found.error;
  const kind = query("kind");
  if (!isChangeKind(kind)) return notFound(csrf);
  const { record, scenario } = found.value;
  if (scenario === null) return unreadablePage(csrf, record.id, 200);
  const { baseline, changed } = await loadState(deps, scenario);
  if (changed?.ok === true) return changeFormPage(csrf, record, kind, changed.value, null);
  const lines = [
    ...(baseline.ok ? [] : describeBaselineProblem(baseline.error)),
    ...(changed === null ? [] : [describePlannerProblem(changed.error)]),
  ];
  return noChangeFormPage(csrf, record.id, kind, problemLines(lines), baselineEvent(baseline));
}

async function changeAdd(visit: Visit): Promise<Reply> {
  const found = await findToChange(visit);
  if (!found.ok) return found.error;
  const { scenario } = found.value;
  const state = await loadState(visit.deps, scenario);
  const { baseline, changed } = state;
  if (!baseline.ok || changed?.ok !== true) return refuse(visit, found.value, [], state);
  const kind = visit.field("kind");
  if (!isChangeKind(kind)) {
    const unknown = { field: "kind", rule: "must be one of the kinds of change" };
    return refuse(visit, found.value, [unknown], state);
  }
  const read = new FieldReader(visit.field);
  const change = readChange(kind, read, changed.value, baseline.value, scenario.changes);
  if (change === undefined) return refuseChange(visit, found.value, read.errors, state);
  const changes = [...scenario.changes, change];
  return save(visit, found.value, { ...scenario, changes }, state);
}

const NO_SUCH_CHANGE: FieldError = { field: "change", rule: "must be one of the changes listed" };

async function changeDelete(visit: Visit): Promise<Reply> {
  const found = await findToChange(visit);
  if (!found.ok) return found.error;
  const { scenario } = found.value;
  if (visit.index >= scenario.changes.length) return refuse(visit, found.value, [NO_SUCH_CHANGE]);
  const changes = scenario.changes.filter((_, n) => n !== visit.index);
  return save(visit, found.value, { ...scenario, changes });
}

/** The changes with change `index` moved one place, or what is wrong. */
function moved(
  changes: readonly Change[],
  index: number,
  direction: string,
): MoneyResult<readonly Change[], FieldError> {
  const change = changes[index];
  if (change === undefined) return fail(NO_SUCH_CHANGE);
  if (direction !== "up" && direction !== "down")
    return fail({ field: "direction", rule: "must be up or down" });
  const other = direction === "up" ? index - 1 : index + 1;
  const neighbour = changes[other];
  if (neighbour === undefined)
    return fail({ field: "direction", rule: "must not move a change past either end of the list" });
  return ok(changes.with(index, neighbour).with(other, change));
}

async function changeMove(visit: Visit): Promise<Reply> {
  const found = await findToChange(visit);
  if (!found.ok) return found.error;
  const { scenario } = found.value;
  const changes = moved(scenario.changes, visit.index, visit.field("direction"));
  if (!changes.ok) return refuse(visit, found.value, [changes.error]);
  return save(visit, found.value, { ...scenario, changes: changes.value });
}

export type ScenarioRoute = Exclude<
  RouteName,
  | "login"
  | "logout"
  | "style"
  | "client-script"
  | "evaluation"
  | "preview-edits"
  | "preview-change"
  | "investments"
  | "investment-fund"
  | "investment-fund-form"
  | "investment-fund-add"
  | "investment-entry-form"
  | "investment-entry-add"
  | "investment-entry-edit-form"
  | "investment-entry-edit"
  | "investment-entry-withdraw-form"
  | "investment-entry-withdraw"
>;

export const SCENARIO_ROUTES: Readonly<Record<ScenarioRoute, (visit: Visit) => Promise<Reply>>> = {
  list: (visit) => list(visit),
  create,
  show,
  rename,
  duplicate,
  "delete-confirm": confirmDelete,
  delete: remove,
  "change-form": changeForm,
  "change-add": changeAdd,
  "change-delete": changeDelete,
  "change-move": changeMove,
  edits: saveEdits,
};
