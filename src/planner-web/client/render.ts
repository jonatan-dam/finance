// What the preview panel shows for each answer (src/planner-web/SPEC.md § Interactive pages, Client
// scripts, behaviour 5 to 7; T039). Every text is a string of the response or one of the fixed texts
// below; the client never formats a number. The answer is checked for shape before anything is built.

import type { PreviewResponse, WireAmount, WireCheck, WireFieldError, WireRow } from "../wire.js";
import { budgetChart, lendingChart } from "./charts.js";
import { html } from "./dom.js";
import type { DocumentLike, ElementLike } from "./types.js";

export const FIELDS_MESSAGE = "Fill in or fix the marked fields to see a preview.";
export const CONFLICT_MESSAGE = "This scenario was changed elsewhere. Reload the page.";
export const SESSION_MESSAGE = "The session has ended. Open the access link again.";
export const NOT_AVAILABLE = "Preview not available.";
/** Label of the deduction line and the table's first column (words not set by the SPEC) [U, T039 plan]. */
const DEDUCTION_LABEL = "Interest deduction a year:";
const FIGURE_HEADER = "Figure";

// ---- Shape checks: anything unexpected makes the whole answer unusable ----

type Json = Readonly<Record<string, unknown>>;

export const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
export const isString = (v: unknown): v is string => typeof v === "string";
export const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
const isOre = (v: unknown): v is number | null => v === null || Number.isSafeInteger(v);
export const isArrayOf = <T>(v: unknown, item: (x: unknown) => x is T): v is readonly T[] =>
  Array.isArray(v) && v.every(item);

const isAmount = (v: unknown): v is WireAmount => isObject(v) && isOre(v.ore) && isString(v.text);
const isAmountOrNull = (v: unknown): v is WireAmount | null => v === null || isAmount(v);

const isRow = (v: unknown): v is WireRow =>
  isObject(v) &&
  isString(v.key) &&
  isString(v.heading) &&
  isAmountOrNull(v.baseline) &&
  isAmountOrNull(v.scenario) &&
  isAmountOrNull(v.difference) &&
  isBoolean(v.edited) &&
  isBoolean(v.inBudgetChart);

const STATUSES: readonly unknown[] = ["pass", "fail", "unknown", "not-applicable"];

const isCheck = (v: unknown): v is WireCheck =>
  isObject(v) &&
  isString(v.key) &&
  isString(v.heading) &&
  STATUSES.includes(v.status) &&
  isAmount(v.limit) &&
  isAmount(v.actual);

const isFieldError = (v: unknown): v is WireFieldError =>
  isObject(v) && isString(v.field) && isString(v.message);

/** The answer as a `PreviewResponse`, or null when it does not have the stated shape. */
export function asPreviewResponse(v: unknown): PreviewResponse | null {
  if (!isObject(v)) return null;
  switch (v.kind) {
    case "result": {
      const lending = v.lending;
      return isArrayOf(v.rows, isRow) &&
        isObject(lending) &&
        isArrayOf(lending.baseline, isCheck) &&
        isArrayOf(lending.scenario, isCheck) &&
        isAmountOrNull(v.deduction)
        ? (v as PreviewResponse)
        : null;
    }
    case "planner-error":
    case "baseline-error":
      return isArrayOf(v.lines, isString) ? (v as PreviewResponse) : null;
    case "field-errors":
      return isArrayOf(v.errors, isFieldError) ? (v as PreviewResponse) : null;
    case "refused":
      return isString(v.reason) ? (v as PreviewResponse) : null;
    default:
      return null;
  }
}

// ---- Building the panel body ----

const message = (doc: DocumentLike, text: string): ElementLike => html(doc, "p", {}, text);

function deductionLine(doc: DocumentLike, deduction: WireAmount | null): ElementLike {
  return html(
    doc,
    "p",
    { class: "deduction" },
    html(doc, "strong", {}, DEDUCTION_LABEL),
    html(doc, "span", {}, deduction === null ? "unknown" : deduction.text),
  );
}

function cell(doc: DocumentLike, value: WireAmount | null): ElementLike {
  return value === null ? html(doc, "td") : html(doc, "td", { class: "amount" }, value.text);
}

function keyFigures(doc: DocumentLike, rows: readonly WireRow[]): ElementLike {
  const header = html(
    doc,
    "tr",
    {},
    ...[FIGURE_HEADER, "Baseline", "Preview", "Difference"].map((t) => html(doc, "th", {}, t)),
  );
  const body = rows.map((r) => {
    const heading = [html(doc, "span", {}, r.heading)];
    if (r.edited) heading.push(html(doc, "span", { class: "note" }, "edited"));
    return html(
      doc,
      "tr",
      {},
      html(doc, "th", {}, ...heading),
      cell(doc, r.baseline),
      cell(doc, r.scenario),
      cell(doc, r.difference),
    );
  });
  return html(
    doc,
    "table",
    {},
    html(doc, "caption", {}, "Key figures"),
    html(doc, "thead", {}, header),
    html(doc, "tbody", {}, ...body),
  );
}

function lines(doc: DocumentLike, texts: readonly string[]): ElementLike {
  return html(doc, "ul", { class: "errors" }, ...texts.map((t) => html(doc, "li", {}, t)));
}

/** The elements of `[data-preview-body]` for an answer; null (no usable answer) gives the fixed message. */
export function panelContent(doc: DocumentLike, answer: PreviewResponse | null): ElementLike[] {
  if (answer === null) return [message(doc, NOT_AVAILABLE)];
  switch (answer.kind) {
    case "result": {
      const parts = [deductionLine(doc, answer.deduction), keyFigures(doc, answer.rows)];
      for (const chart of [budgetChart(doc, answer.rows), lendingChart(doc, answer.lending)])
        if (chart !== null) parts.push(chart);
      return parts;
    }
    case "field-errors":
      return [message(doc, FIELDS_MESSAGE)];
    case "planner-error":
    case "baseline-error":
      return [lines(doc, answer.lines)];
    case "refused":
      return [
        message(
          doc,
          answer.reason === "conflict"
            ? CONFLICT_MESSAGE
            : answer.reason === "session"
              ? SESSION_MESSAGE
              : NOT_AVAILABLE,
        ),
      ];
  }
}

/** A field message for one input: `<span class="field-error">`. */
export const fieldMessage = (doc: DocumentLike, text: string): ElementLike =>
  html(doc, "span", { class: "field-error" }, text);
