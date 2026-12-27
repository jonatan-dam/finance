// Shared helpers for the tests of the live updates on the compare page (src/planner-web/SPEC.md § Scenario
// page, Live updates; T046). Test code only. A page of the handler is turned into a fake DOM, so the server
// tests and the client tests read the live parts in the same way. Every value is invented.
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- the client's public test surface
import {
  type ClientEnv,
  type FormLike,
  startPlannerClient,
} from "../../src/planner-web/client/index.js";
import {
  FakeClock,
  FakeDocument,
  FakeElement,
  FakeFetch,
  FakeLeave,
  FakeText,
  type FetchCall,
  fire,
  settle,
  type Tree,
} from "./fake-dom.js";
import { type HtmlElement, parsePage } from "./html.js";
import { at, type Fields, get, type Harness, post, SCN, type Session } from "./planner-web.js";
import { formBody, type PreviewResponse, type ResultResponse } from "./planner-web-client.js";

// ---- Wire format (SPEC § Live updates), written out from the SPEC ----

export type WireBar = {
  readonly side: "baseline" | "scenario";
  readonly path: string;
  readonly text: string;
  readonly axis: string;
  readonly x: string;
  readonly width: string;
};
export type WireLine = { readonly name: string; readonly text: string; readonly edited: boolean };
export type WireCell = { readonly path: string; readonly text: string; readonly edited: boolean };
export type WireLive = {
  readonly baseline: string;
  readonly saved: boolean;
  readonly figure: {
    readonly heading: string;
    readonly amountPath: string;
    readonly amount: string;
    readonly caption: string;
    readonly differencePath: string;
    readonly difference: string;
  };
  readonly bars: readonly { readonly heading: string; readonly sides: readonly WireBar[] }[];
  readonly lines: readonly WireLine[];
  readonly table: readonly WireCell[];
};
export type LiveResult = ResultResponse & { readonly live: WireLive };

// ---- Fixed texts ----

export const UPDATING = "Updating…";
export const NOT_SAVED = "Not saved yet";
export const SAVED_AMOUNTS = "Saved amounts";
export const SAME_AS_SAVED = "Same as the saved amounts.";
export const RESULTS_ARE_SAVED = "The results are for the saved amounts. ";
export const REASONS = {
  baselineChanged: "The baseline has changed. Save the amounts or reload the page.",
  fields: "Fix the marked fields.",
  planner: "The typed amounts give no result: ",
  baselineError: "The baseline cannot be read now.",
  conflict: "This scenario was changed elsewhere. Reload the page.",
  session: "The session has ended. Open the access link again.",
  other: "Live results are not available now.",
} as const;

// ---- Pages as a fake DOM ----

const treeOf = (element: HtmlElement): Tree => [
  element.tag,
  Object.fromEntries(element.attrs),
  ...element.children.map((child) => (typeof child === "string" ? child : treeOf(child))),
];

export const domOf = (html: string): FakeDocument => new FakeDocument(treeOf(parsePage(html)));

export async function comparePageText(h: Harness, s: Session, id = SCN): Promise<string> {
  const response = await get(h, at(id), s);
  expect(response.status).toBe(200);
  return response.body;
}

export const compareDom = async (h: Harness, s: Session, id = SCN): Promise<FakeDocument> =>
  domOf(await comparePageText(h, s, id));

// ---- Comparing parts of pages: elements, attributes and texts, with white space ignored ----

export type Shape = string | readonly [tag: string, attrs: readonly string[], ...Shape[]];
type Mask = {
  /** Elements that are left out. */
  readonly drop: (e: FakeElement) => boolean;
  /** Elements whose content is left out. */
  readonly hollow: (e: FakeElement) => boolean;
  /** Attributes that are left out. */
  readonly attrs: (e: FakeElement) => readonly string[];
};
const NO_MASK: Mask = { drop: () => false, hollow: () => false, attrs: () => [] };

/** Ordinary white space only: a U+00A0 is part of an amount. */
const squeeze = (text: string): string => text.replace(/[ \t\r\n]+/g, " ").trim();

export function shape(e: FakeElement, mask: Mask = NO_MASK): Shape {
  const left = mask.attrs(e);
  const attrs = [...e.attrs]
    .filter(([name]) => !left.includes(name))
    .map(([name, value]) => `${name}=${value}`)
    .sort();
  const parts: Shape[] = [];
  let text = "";
  const endText = (): void => {
    if (squeeze(text) !== "") parts.push(squeeze(text));
    text = "";
  };
  if (!mask.hollow(e))
    for (const node of e.nodes) {
      if (node instanceof FakeText) text += node.data;
      else if (!mask.drop(node)) {
        endText();
        parts.push(shape(node, mask));
      }
    }
  endText();
  return [e.localName, attrs, ...parts];
}

export const pageShape = (doc: FakeDocument): Shape => shape(doc.documentElement);

const LIVE_CELL =
  /^(?:scenario\.budget\.(?:savings\.amount|categories\..+\.amount|unallocated|shortfall)|difference\.(?:savings|categories\..+\.amount|unallocated|shortfall))$/;

export const editsFormOf = (doc: FakeDocument): FakeElement =>
  doc.one(`form[action="${at(SCN, "/edits")}"]`);

/** The inputs the user types in: one per line of the edits form. */
export const lineInputs = (doc: FakeDocument): FakeElement[] =>
  editsFormOf(doc).querySelectorAll('input[type="text"]');

/** The `data-value` elements of "Budget a month" that an edit can change, in page order. */
const liveValues = (doc: FakeDocument): FakeElement[] =>
  doc.all("[data-value]").filter((e) => LIVE_CELL.test(e.getAttribute("data-value") ?? ""));

const parentOf = (e: FakeElement): FakeElement => {
  if (e.parent === null) throw new Error("an element without a parent");
  return e.parent;
};

/** The four live parts, without marks and input values. */
export function liveParts(doc: FakeDocument): unknown {
  return {
    figure: shape(doc.one('[data-live="figure"]')),
    bars: shape(doc.one('[data-live="bars"]')),
    placeholders: lineInputs(doc).map((e) => [
      e.getAttribute("name"),
      e.getAttribute("placeholder"),
    ]),
    amounts: doc.all("[data-live-amount]").map((e) => shape(e)),
    table: liveValues(doc).map((e) => shape(parentOf(e))),
  };
}

/** The page without the live parts, marks, bar, message and field messages, and without line values. */
export function restOfPage(doc: FakeDocument, revisions: "keep" | "ignore" = "keep"): Shape {
  const lines = new Set(lineInputs(doc));
  const cells = new Set(liveValues(doc).map(parentOf));
  const isLive = (e: FakeElement): boolean =>
    e.hasAttribute("data-live") || e.hasAttribute("data-live-amount");
  const isBar = (e: FakeElement): boolean => e.getAttribute("class") === "live-bar";
  return shape(doc.documentElement, {
    drop: (e) => e.getAttribute("class") === "field-error",
    hollow: (e) => isLive(e) || cells.has(e),
    attrs: (e) => {
      if (lines.has(e)) return ["value", "placeholder"];
      if (isBar(e) || e.getAttribute("data-live") === "mark") return ["hidden"];
      if (revisions === "ignore" && e.getAttribute("name") === "revision") return ["value"];
      return [];
    },
  });
}

// ---- The live parts as `WireLive` ----

const textOf = (e: FakeElement): string => squeeze(e.textContent);
const attr = (e: FakeElement | null, name: string): string => {
  const value = e?.getAttribute(name) ?? null;
  if (value === null) throw new Error(`no ${name}`);
  return value;
};

/** What `live` has to be for a page: everything but `saved`, read from the page itself. */
export function liveOfPage(doc: FakeDocument): Omit<WireLive, "saved"> {
  const figure = doc.one('[data-live="figure"]');
  const [amount, difference, ...more] = figure.querySelectorAll("[data-summary]");
  if (amount === undefined || difference === undefined || more.length > 0)
    throw new Error("the second figure needs two data-summary elements");
  const texts = figure.texts().map(squeeze);
  const [heading, caption, ...others] = texts.filter(
    (t) => t !== "" && t !== textOf(amount) && t !== textOf(difference),
  );
  if (heading === undefined || caption === undefined || others.length > 0)
    throw new Error("the second figure needs a heading and a caption");

  const bars: { heading: string; sides: WireBar[] }[] = [];
  for (const e of doc.one('[data-live="bars"]').descendants()) {
    if (e.localName === "h3") bars.push({ heading: textOf(e), sides: [] });
    if (!e.hasAttribute("data-bar")) continue;
    const path = attr(e, "data-bar");
    bars.at(-1)?.sides.push({
      side: path.startsWith("baseline.") ? "baseline" : "scenario",
      path,
      text: textOf(e),
      axis: attr(e.querySelector("line"), "x1"),
      x: attr(e.querySelector("rect"), "x"),
      width: attr(e.querySelector("rect"), "width"),
    });
  }
  return {
    baseline: attr(editsFormOf(doc), "data-baseline"),
    figure: {
      heading,
      amountPath: attr(amount, "data-summary"),
      amount: textOf(amount),
      caption,
      differencePath: attr(difference, "data-summary"),
      difference: textOf(difference),
    },
    bars,
    lines: lineInputs(doc).map((input) => {
      const name = attr(input, "name");
      return {
        name,
        text: textOf(doc.one(`[data-live-amount="${name}"]`)),
        edited: !input.hasAttribute("placeholder"),
      };
    }),
    table: liveValues(doc).map((e) => ({
      path: attr(e, "data-value"),
      text: textOf(e),
      edited: e.hasAttribute("data-edited"),
    })),
  };
}

// ---- Requests ----

/** The session's token as the client sends it. */
export const withHeader = (s: Session) => ({ "x-csrf-token": s.csrf });

/** The answer of `preview-edits` for these fields (with their `revision`). */
export async function preview(
  h: Harness,
  s: Session,
  fields: Fields,
  id = SCN,
): Promise<{ status: number; body: PreviewResponse }> {
  const { status, body } = await post(h, at(id, "/preview/edits"), fields, s, withHeader(s));
  return { status, body: JSON.parse(body) as PreviewResponse };
}

/** The `live` of a `preview-edits` result. */
export async function live(h: Harness, s: Session, fields: Fields): Promise<WireLive> {
  const { body } = await preview(h, s, fields);
  if (body.kind !== "result" || !("live" in body))
    throw new Error(`expected a result with live, got ${JSON.stringify(body).slice(0, 200)}`);
  return (body as LiveResult).live;
}

/** Saves the fields and gives the page after saving. */
export async function savedPage(h: Harness, s: Session, fields: Fields): Promise<FakeDocument> {
  const response = await post(h, at(SCN, "/edits"), fields, s);
  expect(response.status, "the edits are saved").toBe(303);
  return compareDom(h, s);
}

// ---- The client on a page of the handler ----

export type Live = {
  readonly h: Harness;
  readonly s: Session;
  readonly doc: FakeDocument;
  readonly clock: FakeClock;
  readonly net: FakeFetch;
  /** The leave listeners the client added (T110). */
  readonly leaving: FakeLeave;
  /** The page, its live parts and the rest of it as the server sent them. */
  readonly sent: { readonly page: Shape; readonly parts: unknown; readonly rest: Shape };
  readonly input: (name: string) => FakeElement;
  /** Sets the value and fires the event, as typing does. */
  readonly type: (name: string, value: string, event?: "input" | "change") => void;
};

/** Starts the client on any page of the handler, also one without live updates. */
export function startOn(doc: FakeDocument): Pick<Live, "clock" | "net" | "leaving"> {
  const clock = new FakeClock();
  const net = new FakeFetch(clock);
  const leaving = new FakeLeave();
  const env: ClientEnv = {
    document: doc,
    fetch: net.fetch,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    formBody: (form: FormLike) => {
      if (!(form instanceof FakeElement)) throw new Error("fake DOM: formBody needs a fake form");
      return formBody(form);
    },
    addLeaveListener: leaving.addLeaveListener,
  };
  startPlannerClient(env);
  return { clock, net, leaving };
}

/** Starts the client on this page; `before` changes the page first, as a browser or the user would. */
export function startLive(
  h: Harness,
  s: Session,
  html: string,
  before: (doc: FakeDocument) => void = () => undefined,
): Live {
  const doc = domOf(html);
  before(doc);
  const sent = { page: pageShape(doc), parts: liveParts(doc), rest: restOfPage(doc) };
  const { clock, net, leaving } = startOn(doc);
  const input = (name: string): FakeElement => {
    const found = lineInputs(doc).find((e) => e.getAttribute("name") === name);
    if (found === undefined) throw new Error(`no input ${name}`);
    return found;
  };
  return {
    h,
    s,
    doc,
    clock,
    net,
    leaving,
    sent,
    input,
    type: (name, value, event = "input") => {
      const element = input(name);
      element.value = value;
      fire(element, event);
    },
  };
}

export function sentCall(c: Live, index: number): FetchCall {
  const found = c.net.calls[index];
  if (found === undefined)
    throw new Error(`request ${String(index)} was not sent (${String(c.net.calls.length)} sent)`);
  return found;
}

/** The handler's own answer to the request the client sent. */
export async function handled(c: Live, index: number): Promise<{ status: number; body: string }> {
  const { path, init } = sentCall(c, index);
  expect(init.method).toBe("POST");
  const fields = Object.fromEntries(new URLSearchParams(init.body ?? ""));
  const token = Object.entries(init.headers ?? {}).find(
    ([name]) => name.toLowerCase() === "x-csrf-token",
  )?.[1];
  const { status, body } = await post(c.h, path, fields, c.s, { "x-csrf-token": token });
  return { status, body };
}

/** Lets the handler answer the request and the client show the answer. */
export async function serve(c: Live, index: number): Promise<string> {
  const { status, body } = await handled(c, index);
  sentCall(c, index).answer(body, status);
  await settle();
  return body;
}

/** Types each field now and waits until the request for them is sent. */
export async function typeAll(c: Live, fields: Fields): Promise<void> {
  for (const [name, value] of Object.entries(fields)) c.type(name, value);
  c.clock.advanceTo(c.clock.now + 300);
  await settle();
}

/** Types, and shows the handler's answer. Returns the answer's text. */
export async function update(c: Live, fields: Fields): Promise<string> {
  await typeAll(c, fields);
  return serve(c, c.net.calls.length - 1);
}

// ---- The state shown ----

export type ShownState = {
  /** The marks' texts, in page order; null for a hidden one. The last is the bar's. */
  readonly marks: readonly (string | null)[];
  /** The bar's own text; null when the bar is hidden. */
  readonly bar: string | null;
  readonly message: string;
};

export function stateOf(doc: FakeDocument): ShownState {
  const bar = doc.one(".live-bar");
  return {
    marks: doc
      .all('[data-live="mark"]')
      .map((e) => (e.hasAttribute("hidden") ? null : e.textContent)),
    bar: bar.hasAttribute("hidden") ? null : doc.one('[data-live="bar-text"]').textContent,
    message: doc.one('[data-live="message"]').textContent,
  };
}

/** Marks in the four live parts and in the bar. */
const marks = (text: string | null): (string | null)[] => [text, text, text, text, text];

export const NOTHING_SHOWN: ShownState = { marks: marks(null), bar: null, message: "" };
export const SAVED_STATE: ShownState = { marks: marks(null), bar: null, message: SAME_AS_SAVED };
export const updatingState = (bar = "", message = ""): ShownState => ({
  marks: marks(UPDATING),
  bar,
  message,
});
export const unsavedState = (figure: string): ShownState => ({
  marks: marks(NOT_SAVED),
  bar: figure,
  message: `${NOT_SAVED}. ${figure}`,
});
export const noNewResults = (reason: string): ShownState => ({
  marks: marks(SAVED_AMOUNTS),
  bar: reason,
  message: `${RESULTS_ARE_SAVED}${reason}`,
});

/** The messages at the fields: each with the name of the input right before it. */
export const fieldMessages = (doc: FakeDocument): (readonly [string | null, string])[] =>
  doc
    .all(".field-error")
    .map((e) => [e.previousElementSibling?.getAttribute("name") ?? null, e.textContent] as const);
