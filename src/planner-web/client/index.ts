// The planner page's preview client (src/planner-web/SPEC.md § Interactive pages, Client scripts; T039).
// It reads the panel and the form the server rendered, asks the page's own JSON routes for the
// planner's answer, and shows it. It never submits a form, never writes to browser storage and never
// navigates; everything it needs from the browser comes in through `ClientEnv`.

import type { PreviewResponse } from "../wire.js";
import { asPreviewResponse, fieldMessage, panelContent } from "./render.js";
import type { ClientEnv, ElementLike, EventLike, FetchInitLike, ResponseLike } from "./types.js";

export { CHART_UNITS } from "./charts.js";
export type {
  ClientEnv,
  DocumentLike,
  ElementLike,
  EventLike,
  FetchInitLike,
  FormLike,
  ResponseLike,
} from "./types.js";

/** Wait after the last input before a preview request. */
export const PREVIEW_DELAY_MS = 300;

/** The options every request uses. */
const OPTIONS = { credentials: "same-origin", cache: "no-store", redirect: "error" } as const;

/** Only a path on this origin: one slash then path characters (never two slashes, a backslash or a scheme). */
const OWN_PATH = /^\/(?![/\\])[\w\-./]*$/;

const ownPath = (path: string | null): path is string => path !== null && OWN_PATH.test(path);

/** The answer's JSON body as a `PreviewResponse`, or null when it is not one. */
async function readAnswer(response: ResponseLike): Promise<PreviewResponse | null> {
  const type = response.headers.get("content-type") ?? "";
  if (!/^application\/json\s*(?:;|$)/i.test(type)) return null;
  return asPreviewResponse(await response.json());
}

/** The named controls of a form, in document order. */
const controls = (form: ElementLike): ElementLike[] => Array.from(form.querySelectorAll("[name]"));

/** Wires the preview panel on the current page; does nothing on a page without one. */
export function startPlannerClient(env: ClientEnv): void {
  const doc = env.document;
  const panel = doc.getElementById("preview");
  if (panel === null) return;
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

  const send = (path: string, init: FetchInitLike): void => {
    latest += 1;
    const id = latest;
    env
      .fetch(path, init)
      .then(readAnswer)
      .then(
        (answer) => answer,
        () => null,
      )
      .then((answer) => {
        if (id === latest) show(answer);
      })
      .catch(() => undefined);
  };

  panel.removeAttribute("hidden");
  send(source, { method: "GET", ...OPTIONS });

  if (form === null || !ownPath(target)) return;
  let timer: unknown;
  const post = (): void => {
    timer = undefined;
    const csrf = controls(form).find((e) => e.getAttribute("name") === "csrf");
    send(target, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
        "x-csrf-token": csrf?.getAttribute("value") ?? "",
      },
      body: env.formBody(form),
      ...OPTIONS,
    });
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
