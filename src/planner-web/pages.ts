// Replies and every page but the compare page and the investment pages (SPEC § Pages).

import { CHANGE_FORMS, type ChangeKind, type FieldText } from "./change-fields.js";
import type { Plan, Scenario } from "../planner/index.js";
import { describeBaselineProblem } from "./describe.js";
import { document, type Html, html, NOTHING } from "./html.js";
import { INVESTMENTS_PATH, scenarioPath } from "./routes.js";
import type { FieldError } from "./rules.js";
import { sourceBlock, SOURCES_HEADING } from "./sources.js";
import { baselineEvent, type BaselineProblem, type BaselineState } from "./state.js";
import type { LogEvent, ScenarioRecord } from "./types.js";

// ---- Replies ----

/** A response without the security headers, which the handler adds, and the event to log. */
export type Reply = {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly event: LogEvent | null;
};

const HTML_TYPE = { "content-type": "text/html; charset=utf-8" };

/** `csrf` is the session's token; null when the request has no valid session. */
export function pageReply(
  status: number,
  title: string,
  csrf: string | null,
  body: Html,
  event: LogEvent | null = null,
  script = false,
): Reply {
  return { status, headers: HTML_TYPE, body: document(title, csrf, body, script), event };
}

export function redirect(
  location: string,
  event: LogEvent | null = null,
  headers: Readonly<Record<string, string>> = {},
): Reply {
  return { status: 303, headers: { ...HTML_TYPE, ...headers, location }, body: "", event };
}

/** A page with one sentence and a way on. */
export function messagePage(
  status: number,
  title: string,
  message: string,
  csrf: string | null,
  event: LogEvent | null = null,
): Reply {
  const back = csrf === null ? NOTHING : html`<p><a href="/">All scenarios</a></p>`;
  return pageReply(status, title, csrf, html`<p>${message}</p>${back}`, event);
}

export function internalError(csrf: string | null): Reply {
  return messagePage(500, "Error", "Something went wrong.", csrf, "internal-error");
}

export function notFound(csrf: string | null): Reply {
  return messagePage(404, "Not found", "There is no such page.", csrf);
}

export function conflictPage(csrf: string, id: string): Reply {
  const body = html`<p>The scenario was changed elsewhere, so nothing was saved.</p>
<p><a href="${scenarioPath(id)}">Reload the scenario</a></p>`;
  return pageReply(409, "Changed elsewhere", csrf, body);
}

// ---- Parts ----

/**
 * A POST form with its CSRF token and, for a write to an existing scenario, the revision shown. With
 * `preview`, the path of its preview route, the client script previews what is typed (T039). With
 * `baseline`, the fingerprint of the baseline shown, it updates the page in place (T046).
 */
export function postForm(
  action: string,
  csrf: string,
  revision: number | null,
  content: Html,
  style = "stacked",
  preview: string | null = null,
  baseline: string | null = null,
): Html {
  const shown =
    revision === null
      ? NOTHING
      : html`<input type="hidden" name="revision" value="${String(revision)}">`;
  const previewed = preview === null ? NOTHING : html` data-preview="${preview}"`;
  const live = baseline === null ? NOTHING : html` data-baseline="${baseline}"`;
  return html`<form method="post" action="${action}" class="${style}"${previewed}${live}><input type="hidden" name="csrf" value="${csrf}">${shown}${content}</form>`;
}

export const DISCLAIMER = "Estimates for planning, not financial advice.";

/** The preview panel; hidden until the client script shows it (SPEC § Interactive pages; T039). */
export function previewPanel(id: string): Html {
  return html`<section id="preview" class="preview" data-preview-source="${scenarioPath(id, "/evaluation")}" hidden><h2>Preview</h2><p class="note">${DISCLAIMER}</p><div data-preview-body></div></section>`;
}

/** The mark of a live part, the last thing in its heading; hidden until the client script shows it (T046). */
export const LIVE_MARK: Html = html`<span class="live-mark" data-live="mark" hidden></span>`;

export function textField(name: string, caption: string, value: string): Html {
  return html`<p><label>${caption} <input type="text" name="${name}" value="${value}" autocomplete="off"></label></p>`;
}

/** What was refused, one line per field; nothing without a refused write. */
export function errorList(errors: readonly FieldError[] | null): Html {
  if (errors === null) return NOTHING;
  const lines = errors.map(({ field, rule }) => html`<li>${field}: ${rule}</li>`);
  const list = lines.length === 0 ? NOTHING : html`<ul>${lines}</ul>`;
  return html`<div class="errors" role="alert"><p>Nothing was saved.</p>${list}</div>`;
}

export function problemLines(lines: readonly string[]): Html {
  return html`<div class="errors">${lines.map((line) => html`<p>${line}</p>`)}</div>`;
}

export const baselineProblem = (problem: BaselineProblem): Html =>
  problemLines(describeBaselineProblem(problem));

const deleteLink = (id: string): Html => html`<a href="${scenarioPath(id, "/delete")}">Delete</a>`;

// ---- Pages ----

const UNREADABLE = "Unreadable scenario";

export type Listed = { readonly record: ScenarioRecord; readonly scenario: Scenario | null };

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The state of the baseline and, with stored data, where each number comes from (T132). */
function baselineSections(baseline: BaselineState): Html {
  const section = (content: Html): Html => html`<section><h2>Baseline</h2>${content}</section>`;
  if (!baseline.ok) return section(baselineProblem(baseline.error));
  if (baseline.view === null) return section(html`<p>Baseline loaded</p>`);
  return html`${section(html`<p>Baseline loaded from stored data and the baseline file</p>`)}
<section><h2>${SOURCES_HEADING}</h2>${sourceBlock(baseline.view)}</section>`;
}

/** Every scenario by name and then id; the unreadable ones after them, by id. */
export function listPage(
  csrf: string,
  scenarios: readonly Listed[],
  baseline: BaselineState,
  refused: { readonly name: string; readonly errors: readonly FieldError[] } | null,
): Reply {
  const readable = scenarios
    .flatMap(({ scenario }) => (scenario === null ? [] : [scenario]))
    .sort((a, b) => compareText(a.name, b.name) || compareText(a.id, b.id))
    .map(
      ({ id, name }) => html`<li><a href="${scenarioPath(id)}">${name}</a> ${deleteLink(id)}</li>`,
    );
  const unreadable = scenarios
    .flatMap(({ record, scenario }) => (scenario === null ? [record.id] : []))
    .sort(compareText)
    .map((id) => html`<li>${UNREADABLE} ${id} ${deleteLink(id)}</li>`);
  const create = html`${textField("name", "Name", refused?.name ?? "")}<button>Create</button>`;
  const body = html`${errorList(refused?.errors ?? null)}
${baselineSections(baseline)}
<section><h2>Scenarios</h2><ul>${[...readable, ...unreadable]}</ul></section>
<section><h2>New scenario</h2>${postForm("/scenarios", csrf, null, create)}</section>
<section><h2>Investments</h2><p><a href="${INVESTMENTS_PATH}">Investment overview</a></p></section>`;
  const status = refused === null ? 200 : 422;
  return pageReply(status, "Scenarios", csrf, body, baselineEvent(baseline));
}

export function unreadablePage(csrf: string, id: string, status: 200 | 422): Reply {
  const body = html`<p>The stored scenario ${id} cannot be used. ${deleteLink(id)}</p>
<p><a href="/">All scenarios</a></p>`;
  return pageReply(status, UNREADABLE, csrf, body);
}

export function confirmDeletePage(
  csrf: string,
  { record, scenario }: Listed,
  errors: readonly FieldError[] | null,
): Reply {
  const name = scenario?.name ?? `${UNREADABLE} ${record.id}`;
  const action = scenarioPath(record.id, "/delete");
  const body = html`${errorList(errors)}<p>Delete this scenario? This cannot be undone.</p>
<p>${name}</p>
${postForm(action, csrf, record.revision, html`<button>Delete</button>`)}
<p><a href="/">Cancel</a></p>`;
  return pageReply(errors === null ? 200 : 422, "Delete scenario", csrf, body);
}

export const backToScenario = (id: string): Html =>
  html`<p><a href="${scenarioPath(id)}">Back to the scenario</a></p>`;

/** The form of one change kind, with the targets in `plan`; after a refused post with the typed text. */
export function changeFormPage(
  csrf: string,
  record: ScenarioRecord,
  kind: ChangeKind,
  plan: Plan,
  refused: { readonly typed: FieldText; readonly errors: readonly FieldError[] } | null,
): Reply {
  const { title, fields } = CHANGE_FORMS[kind];
  const controls = fields.map(({ name, caption, choices }) => {
    const typed = refused?.typed(name) ?? "";
    if (choices === undefined) return textField(name, caption, typed);
    const options = [{ value: "", text: "Choose" }, ...choices(plan)].map(
      ({ value, text }) =>
        html`<option value="${value}"${value === typed ? html` selected` : NOTHING}>${text}</option>`,
    );
    return html`<p><label>${caption} <select name="${name}">${options}</select></label></p>`;
  });
  const content = html`<input type="hidden" name="kind" value="${kind}">${controls}<button>Add this change</button>`;
  const action = scenarioPath(record.id, "/changes");
  const preview = scenarioPath(record.id, "/preview/changes");
  const form = postForm(action, csrf, record.revision, content, "stacked", preview);
  const body = html`${errorList(refused?.errors ?? null)}${form}${previewPanel(record.id)}${backToScenario(record.id)}`;
  return pageReply(refused === null ? 200 : 422, title, csrf, body, null, true);
}

/** In place of a change form when there is no plan to change. */
export function noChangeFormPage(
  csrf: string,
  id: string,
  kind: ChangeKind,
  problem: Html,
  event: LogEvent | null,
): Reply {
  const body = html`${problem}${backToScenario(id)}`;
  return pageReply(200, CHANGE_FORMS[kind].title, csrf, body, event);
}
