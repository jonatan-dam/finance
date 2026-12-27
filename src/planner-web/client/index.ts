// The planner page's preview client (src/planner-web/SPEC.md § Interactive pages, Client scripts; T039).
// It reads the panel and the form the server rendered, asks the page's own JSON routes for the
// planner's answer, and shows it. It never submits a form, never writes to browser storage and never
// navigates; everything it needs from the browser comes in through `ClientEnv`.

import type { PreviewResponse } from "../wire.js";
import { startLive } from "./live.js";
import { fieldMessage, panelContent } from "./render.js";
import { controls, getAnswer, ownPath, postAnswer, PREVIEW_DELAY_MS } from "./request.js";
import type { ClientEnv, ElementLike, EventLike } from "./types.js";

export { CHART_UNITS } from "./charts.js";
export { PREVIEW_DELAY_MS } from "./request.js";
export type {
  ClientEnv,
  DocumentLike,
  ElementLike,
  EventLike,
  FetchInitLike,
  FormLike,
  LeaveEventLike,
  ResponseLike,
} from "./types.js";

/** Wires the preview panel or the live updates (T046) of the current page; does nothing without either. */
export function startPlannerClient(env: ClientEnv): void {
  const doc = env.document;
  const panel = doc.getElementById("preview");
  if (panel === null) {
    startLive(env);
    return;
  }
  const source = panel.getAttribute("data-preview-source");
  const body = panel.querySelector("[data-preview-body]");
  if (!ownPath(source) || body === null) return;

  const form = doc.querySelector("form[data-preview]");
  const target = form?.getAttribute("data-preview") ?? null;
  /** Names of the inputs the user typed in or changed since the page loaded. */
  const touched = new Set<string>();
  /** The field messages now shown. */
  let marks: ElementLike[] = [];
  /** Number of the latest request; only its answer is shown. */
  let latest = 0;

  const show = (answer: PreviewResponse | null): void => {
    for (const mark of marks) mark.remove();
    marks = [];
    let content: ElementLike[];
    try {
      content = panelContent(doc, answer);
    } catch {
      content = panelContent(doc, null);
    }
    body.replaceChildren(...content);
    if (answer?.kind !== "field-errors" || form === null) return;
    const inputs = controls(form);
    for (const { field, message } of answer.errors) {
      if (!touched.has(field)) continue;
      const input = inputs.find((e) => e.getAttribute("name") === field);
      if (input === undefined) continue;
      const mark = fieldMessage(doc, message);
      input.after(mark);
      marks.push(mark);
    }
  };

  const showLatest = (request: Promise<PreviewResponse | null>): void => {
    latest += 1;
    const id = latest;
    request
      .then((answer) => {
        if (id === latest) show(answer);
      })
      .catch(() => undefined);
  };

  panel.removeAttribute("hidden");
  showLatest(getAnswer(env, source));

  if (form === null || !ownPath(target)) return;
  let timer: unknown;
  const post = (): void => {
    timer = undefined;
    showLatest(postAnswer(env, target, form));
  };
  const changed = (event: EventLike): void => {
    const name = event.target?.getAttribute("name") ?? null;
    if (name !== null) touched.add(name);
    if (timer !== undefined) env.clearTimeout(timer);
    timer = env.setTimeout(post, PREVIEW_DELAY_MS);
  };
  form.addEventListener("input", changed);
  form.addEventListener("change", changed);
}
