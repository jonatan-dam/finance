// The live updates of the compare page (src/planner-web/SPEC.md § Scenario page, Live updates; T046).
// While the user types in the edits form, the results that an edit can change are replaced where they stand,
// always with a mark. Every text and position is the server's; without new results the server's own content
// comes back. Nothing here compares amounts, changes an input's value or opens or closes a section.
// Leaving the page asks first unless the last shown answer says the amounts are saved (T110).

import type { PreviewResponse, WireBar, WireCell, WireLine, WireLive } from "../wire.js";
import { html, svg } from "./dom.js";
import {
  CONFLICT_MESSAGE,
  fieldMessage,
  isArrayOf,
  isBoolean,
  isObject,
  isString,
  SESSION_MESSAGE,
} from "./render.js";
import { controls, ownPath, postAnswer, PREVIEW_DELAY_MS } from "./request.js";
import type { ClientEnv, DocumentLike, ElementLike } from "./types.js";

const UPDATING = "Updating…";
const NOT_SAVED = "Not saved yet";
const SAVED_AMOUNTS = "Saved amounts";
const SAME_AS_SAVED = "Same as the saved amounts.";
const RESULTS_ARE_SAVED = "The results are for the saved amounts.";
const BASELINE_CHANGED = "The baseline has changed. Save the amounts or reload the page.";
const FIX_FIELDS = "Fix the marked fields.";
const NO_RESULT = "The typed amounts give no result:";
const BASELINE_ERROR = "The baseline cannot be read now.";
const NO_LIVE_RESULTS = "Live results are not available now.";

// ---- Shape of `live`: anything unexpected makes the whole answer unusable ----

const isBar = (v: unknown): v is WireBar =>
  isObject(v) &&
  (v.side === "baseline" || v.side === "scenario") &&
  [v.path, v.text, v.axis, v.x, v.width].every(isString);

const isBarRow = (v: unknown): v is WireLive["bars"][number] =>
  isObject(v) && isString(v.heading) && isArrayOf(v.sides, isBar);

const isFigure = (v: unknown): v is WireLive["figure"] =>
  isObject(v) &&
  [v.heading, v.amountPath, v.amount, v.caption, v.differencePath, v.difference].every(isString);

const isLine = (v: unknown): v is WireLine =>
  isObject(v) && isString(v.name) && isString(v.text) && isBoolean(v.edited);

const isCell = (v: unknown): v is WireCell =>
  isObject(v) && isString(v.path) && isString(v.text) && isBoolean(v.edited);

const isLive = (v: unknown): v is WireLive =>
  isObject(v) &&
  isString(v.baseline) &&
  isBoolean(v.saved) &&
  isFigure(v.figure) &&
  isArrayOf(v.bars, isBarRow) &&
  isArrayOf(v.lines, isLine) &&
  isArrayOf(v.table, isCell);

// ---- Drawing, with the same markup as the server's summary.ts and bars.ts ----

function figureContent(doc: DocumentLike, figure: WireLive["figure"]): ElementLike[] {
  const amount = { class: "figure-amount", "data-summary": figure.amountPath };
  const difference = html(doc, "p", {}, `${figure.caption} `);
  difference.append(
    html(doc, "span", { "data-summary": figure.differencePath }, figure.difference),
  );
  return [html(doc, "h3", {}, figure.heading), html(doc, "p", amount, figure.amount), difference];
}

function barContent(doc: DocumentLike, { side, path, text, axis, x, width }: WireBar): ElementLike {
  const element = html(doc, "div", { "data-bar": path }, text);
  element.append(
    svg(
      doc,
      "svg",
      { "aria-hidden": "true" },
      svg(doc, "line", { class: "axis", x1: axis, x2: axis, y1: "0%", y2: "100%" }),
      svg(doc, "rect", { class: `bar ${side}`, x, width, y: "15%", height: "70%" }),
    ),
  );
  return element;
}

const barsContent = (doc: DocumentLike, bars: WireLive["bars"]): ElementLike[] =>
  bars.flatMap(({ heading, sides }) => [
    html(doc, "h3", {}, heading),
    ...sides.map((bar) => barContent(doc, bar)),
  ]);

// ---- The live parts of the page ----

/** What the live parts show: the server's own content or that of an answer, always all of it. */
type View = {
  readonly figure: readonly ElementLike[];
  readonly bars: readonly ElementLike[];
  /** By the name of the input; the placeholder is null when there is none. */
  readonly lines: ReadonlyMap<
    string,
    { readonly text: string; readonly placeholder: string | null }
  >;
  /** By `data-value`. */
  readonly cells: ReadonlyMap<string, { readonly text: string; readonly edited: boolean }>;
};

type Parts = {
  /** What the server sent. */
  readonly own: View;
  /** The view of an answer, or null when the answer does not fit the page. Changes nothing on the page. */
  readonly viewOf: (live: WireLive) => View | null;
  readonly put: (view: View) => void;
};

const textOf = (element: ElementLike): string => element.textContent ?? "";

/** Elements that already have the text are left alone. */
function setText(element: ElementLike, text: string): void {
  if (textOf(element) !== text) element.textContent = text;
}

/** The live parts as the server sent them, or null when the page does not have them all. */
function findParts(doc: DocumentLike, main: ElementLike, form: ElementLike): Parts | null {
  const figure = main.querySelector('[data-live="figure"]');
  const bars = main.querySelector('[data-live="bars"]');
  if (figure === null || bars === null) return null;

  const inputs = new Map(controls(form).map((e) => [e.getAttribute("name"), e]));
  const lines = new Map<string, { input: ElementLike; amount: ElementLike }>();
  for (const amount of Array.from(form.querySelectorAll("[data-live-amount]"))) {
    const name = amount.getAttribute("data-live-amount") ?? "";
    const input = inputs.get(name);
    if (input === undefined) return null;
    lines.set(name, { input, amount });
  }

  const cells = new Map<string, { value: ElementLike; note: ElementLike }>();
  for (const value of Array.from(main.querySelectorAll("[data-value]"))) {
    const next = value.hasAttribute("data-edited") ? value.nextElementSibling : null;
    // The space belongs to the note: the client cannot add a text node of its own next to an element.
    const note = next ?? html(doc, "span", { class: "note" }, " edited");
    cells.set(value.getAttribute("data-value") ?? "", { value, note });
  }

  const own: View = {
    figure: Array.from(figure.children),
    bars: Array.from(bars.children),
    lines: new Map(
      Array.from(lines, ([name, { input, amount }]) => [
        name,
        { text: textOf(amount), placeholder: input.getAttribute("placeholder") },
      ]),
    ),
    cells: new Map(
      Array.from(cells, ([path, { value }]) => [
        path,
        { text: textOf(value), edited: value.hasAttribute("data-edited") },
      ]),
    ),
  };

  const viewOf = (live: WireLive): View | null => {
    const newLines = new Map(
      live.lines.map(({ name, text, edited }) => [
        name,
        { text, placeholder: edited ? null : text },
      ]),
    );
    // Every line of the page and no other, so that own and new results never stand side by side.
    if (newLines.size !== lines.size || live.lines.some(({ name }) => !lines.has(name)))
      return null;
    if (live.table.some(({ path }) => !cells.has(path))) return null;
    return {
      figure: figureContent(doc, live.figure),
      bars: barsContent(doc, live.bars),
      lines: newLines,
      cells: new Map([...own.cells, ...live.table.map((cell) => [cell.path, cell] as const)]),
    };
  };

  const put = (view: View): void => {
    figure.replaceChildren(...view.figure);
    bars.replaceChildren(...view.bars);
    for (const [name, { input, amount }] of lines) {
      const line = view.lines.get(name);
      if (line === undefined) continue;
      setText(amount, line.text);
      if (line.placeholder === null) input.removeAttribute("placeholder");
      else input.setAttribute("placeholder", line.placeholder);
    }
    for (const [path, { value, note }] of cells) {
      const cell = view.cells.get(path);
      if (cell === undefined) continue;
      setText(value, cell.text);
      if (cell.edited === value.hasAttribute("data-edited")) continue;
      if (cell.edited) {
        value.setAttribute("data-edited", "true");
        value.after(note);
      } else {
        value.removeAttribute("data-edited");
        note.remove();
      }
    }
  };

  return { own, viewOf, put };
}

// ---- Marks, bar and message ----

type Status = {
  readonly updating: () => void;
  readonly saved: () => void;
  readonly unsaved: (text: string) => void;
  readonly noNewResults: (reason: string) => void;
};

/** The marks, the bar and the message, or null when the page does not have them all. */
function findStatus(main: ElementLike): Status | null {
  const marks = Array.from(main.querySelectorAll('[data-live="mark"]'));
  const message = main.querySelector('[data-live="message"]');
  const bar = main.querySelector(".live-bar");
  const barText = main.querySelector('[data-live="bar-text"]');
  if (marks.length === 0 || message === null || bar === null || barText === null) return null;
  /** Whether a state other than "saved" has been shown. */
  let used = false;

  /** Marks and bar are shown or hidden together. */
  const mark = (text: string | null): void => {
    for (const element of [...marks, bar])
      if (text === null) element.setAttribute("hidden", "");
      else element.removeAttribute("hidden");
    for (const element of marks) setText(element, text ?? "");
    if (text !== null) used = true;
  };
  const tell = (text: string, inBar: string): void => {
    setText(barText, inBar);
    setText(message, text);
  };

  return {
    updating: () => {
      mark(UPDATING);
    },
    saved: () => {
      mark(null);
      tell(used ? SAME_AS_SAVED : "", "");
    },
    unsaved: (text) => {
      mark(NOT_SAVED);
      tell(`${NOT_SAVED}. ${text}`, text);
    },
    noNewResults: (reason) => {
      mark(SAVED_AMOUNTS);
      tell(`${RESULTS_ARE_SAVED} ${reason}`, reason);
    },
  };
}

// ---- Answers ----

type Outcome =
  | { readonly kind: "saved" }
  | { readonly kind: "unsaved"; readonly view: View; readonly text: string }
  | { readonly kind: "none"; readonly reason: string };

const none = (reason: string): Outcome => ({ kind: "none", reason });

/** What to show for an answer to a page made from `baseline`. Changes nothing on the page. */
function outcomeOf(answer: PreviewResponse | null, baseline: string, parts: Parts): Outcome {
  if (answer === null) return none(NO_LIVE_RESULTS);
  switch (answer.kind) {
    case "result": {
      const live: unknown = answer.live;
      if (!isLive(live)) return none(NO_LIVE_RESULTS);
      // Before the elements: another baseline can have categories that the page does not have.
      if (live.baseline !== baseline) return none(BASELINE_CHANGED);
      const view = parts.viewOf(live);
      if (view === null) return none(NO_LIVE_RESULTS);
      if (live.saved) return { kind: "saved" };
      return { kind: "unsaved", view, text: `${live.figure.heading}: ${live.figure.amount}` };
    }
    case "field-errors":
      return none(FIX_FIELDS);
    case "planner-error":
      return none(`${NO_RESULT} ${answer.lines.join("; ")}`);
    case "baseline-error":
      return none(BASELINE_ERROR);
    case "refused":
      if (answer.reason === "conflict") return none(CONFLICT_MESSAGE);
      return none(answer.reason === "session" ? SESSION_MESSAGE : NO_LIVE_RESULTS);
  }
}

/**
 * Whether the server says that the amounts in the form are saved. Not read from the outcome: a saved
 * answer for another baseline, or one that does not fit the page, gives no new results either.
 */
function saysSaved(answer: PreviewResponse | null): boolean {
  if (answer?.kind !== "result") return false;
  const live: unknown = answer.live;
  return isLive(live) && live.saved;
}

// ---- Start ----

/** Wires the live updates of the compare page; does nothing on a page without their markup. */
export function startLive(env: ClientEnv): void {
  const doc = env.document;
  const main = doc.querySelector("main");
  const form = main?.querySelector("form[data-preview][data-baseline]") ?? null;
  if (main === null || form === null) return;
  const target = form.getAttribute("data-preview");
  const baseline = form.getAttribute("data-baseline");
  const parts = findParts(doc, main, form);
  const status = findStatus(main);
  if (!ownPath(target) || baseline === null || parts === null || status === null) return;

  /** The field messages now shown. */
  let messages: ElementLike[] = [];
  const showMessages = (answer: PreviewResponse | null): void => {
    for (const message of messages) message.remove();
    messages = [];
    if (answer?.kind !== "field-errors") return;
    const inputs = controls(form);
    for (const { field, message } of answer.errors) {
      const input = inputs.find((e) => e.getAttribute("name") === field);
      if (input === undefined) continue;
      const element = fieldMessage(doc, message);
      input.after(element);
      messages.push(element);
    }
  };

  /** Whether the form may have amounts that are not saved. */
  let warning = false;
  /** Whether the edits form was submitted; excuses one leaving, until a field changes. */
  let submitted = false;

  const show = (answer: PreviewResponse | null): void => {
    warning = !saysSaved(answer);
    const outcome = outcomeOf(answer, baseline, parts);
    parts.put(outcome.kind === "unsaved" ? outcome.view : parts.own);
    showMessages(answer);
    if (outcome.kind === "saved") status.saved();
    else if (outcome.kind === "unsaved") status.unsaved(outcome.text);
    else status.noNewResults(outcome.reason);
  };

  /** Goes up at each change and each request; an answer counts only while it is still its request's. */
  let current = 0;
  const post = (): void => {
    current += 1;
    const id = current;
    postAnswer(env, target, form)
      .then((answer) => {
        if (id !== current) return;
        try {
          show(answer);
        } catch {
          show(null);
        }
      })
      .catch(() => undefined);
  };

  /** The fields after the last event, or at the start. */
  let fields = env.formBody(form);
  let timer: unknown;
  const changed = (): void => {
    const now = env.formBody(form);
    if (now === fields) return;
    fields = now;
    warning = true;
    submitted = false;
    current += 1;
    status.updating();
    if (timer !== undefined) env.clearTimeout(timer);
    timer = env.setTimeout(() => {
      timer = undefined;
      post();
    }, PREVIEW_DELAY_MS);
  };
  form.addEventListener("input", changed);
  form.addEventListener("change", changed);
  form.addEventListener("submit", () => {
    submitted = true;
  });
  env.addLeaveListener((event) => {
    const asks = warning && !submitted;
    submitted = false;
    if (!asks) return;
    event.preventDefault();
    event.returnValue = true;
  });
  post();
}
