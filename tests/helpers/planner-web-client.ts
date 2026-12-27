// Shared helpers for the planner page's client tests (src/planner-web/SPEC.md § Interactive pages; T039).
// Test code only. The wire types are written out from the SPEC here, so the tests do not depend on how
// the implementation names its files. Every value is invented.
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
  type FetchCall,
  fire,
  settle,
  type Tree,
} from "./fake-dom.js";

// ---- Wire format (SPEC § Interactive pages, Wire format) ----

export type WireAmount = { readonly ore: number | null; readonly text: string };
export type WireRow = {
  readonly key: string;
  readonly heading: string;
  readonly baseline: WireAmount | null;
  readonly scenario: WireAmount | null;
  readonly difference: WireAmount | null;
  readonly edited: boolean;
  readonly inBudgetChart: boolean;
};
export type WireCheck = {
  readonly key: string;
  readonly heading: string;
  readonly status: "pass" | "fail" | "unknown" | "not-applicable";
  readonly reason: "unknown-fact" | "other-debt" | null;
  readonly limit: WireAmount;
  readonly actual: WireAmount;
};
export type WireFieldError = { readonly field: string; readonly message: string };
export type RefusedReason =
  | "session"
  | "csrf"
  | "media-type"
  | "too-large"
  | "not-found"
  | "revision"
  | "conflict"
  | "unreadable"
  | "internal";
export type ResultResponse = {
  readonly kind: "result";
  readonly revision: number;
  readonly rows: readonly WireRow[];
  readonly lending: {
    readonly baseline: readonly WireCheck[];
    readonly scenario: readonly WireCheck[];
  };
  readonly deduction: WireAmount | null;
};
export type PreviewResponse =
  | ResultResponse
  | { readonly kind: "planner-error"; readonly revision: number; readonly lines: readonly string[] }
  | { readonly kind: "baseline-error"; readonly lines: readonly string[] }
  | { readonly kind: "field-errors"; readonly errors: readonly WireFieldError[] }
  | { readonly kind: "refused"; readonly reason: RefusedReason };

export const REFUSED_REASONS: readonly RefusedReason[] = [
  "session",
  "csrf",
  "media-type",
  "too-large",
  "not-found",
  "revision",
  "conflict",
  "unreadable",
  "internal",
];

// ---- Fixed texts of § Interactive pages ----

export const NBSP = "\u00a0";
export const DISCLAIMER = "Estimates for planning, not financial advice.";
export const FIELDS_MESSAGE = "Fill in or fix the marked fields to see a preview.";
export const CONFLICT_MESSAGE = "This scenario was changed elsewhere. Reload the page.";
export const SESSION_MESSAGE = "The session has ended. Open the access link again.";
export const NOT_AVAILABLE = "Preview not available.";
export const BUDGET_LABEL = "Budget a month, baseline and scenario";
export const LENDING_LABEL = "Lending checks, baseline and scenario";
export const FIXED_TEXTS: readonly string[] = [
  "Preview",
  DISCLAIMER,
  "Key figures",
  "Baseline",
  "Scenario",
  "Difference",
  "edited",
  "unknown",
  FIELDS_MESSAGE,
  CONFLICT_MESSAGE,
  SESSION_MESSAGE,
  NOT_AVAILABLE,
];
/** SPEC § Client scripts, DOM rules. */
export const ALLOWED_ATTRIBUTES: readonly string[] = [
  "class",
  "id",
  "role",
  "aria-label",
  "aria-labelledby",
  "hidden",
  "viewBox",
  "x",
  "y",
  "x1",
  "x2",
  "y1",
  "y2",
  "width",
  "height",
  "data-key",
  "data-side",
];

// ---- Synthetic answers ----

/** The SPEC's display form of øre, written independently of the module: "-12 600,00 kr" with U+00A0. */
export function kr(amount: number): string {
  const digits = String(Math.abs(amount)).padStart(3, "0");
  const groups = digits.slice(0, -2).replace(/\B(?=(?:\d{3})+$)/g, NBSP);
  return `${amount < 0 ? "-" : ""}${groups},${digits.slice(-2)}${NBSP}kr`;
}

export const amount = (ore: number | null): WireAmount => ({
  ore,
  text: ore === null ? "-" : kr(ore),
});

export function row(
  key: string,
  heading: string,
  values: readonly [number | null, number | null, number | null],
  over: Partial<Pick<WireRow, "edited" | "inBudgetChart">> = {},
): WireRow {
  const [b, s, d] = values;
  return {
    key,
    heading,
    baseline: b === null ? null : amount(b),
    scenario: s === null ? null : amount(s),
    difference: d === null ? null : amount(d),
    edited: over.edited ?? false,
    inBudgetChart: over.inBudgetChart ?? false,
  };
}

export function check(
  key: string,
  heading: string,
  status: WireCheck["status"],
  limit: number | null,
  actual: number | null,
): WireCheck {
  return { key, heading, status, reason: null, limit: amount(limit), actual: amount(actual) };
}

/**
 * A synthetic `result` in the SPEC's row order, with two categories. `tag` is added to the net income
 * texts so that answers can be told apart.
 */
export function result(over: Partial<ResultResponse> = {}, tag = 0): ResultResponse {
  return {
    kind: "result",
    revision: 2,
    rows: [
      row("netIncome", "Net income", [5_000_000 + tag, 5_000_000 + tag, 0]),
      row("fixedCostsTotal", "Fixed costs", [1_200_000, 1_200_000, 0], { inBudgetChart: true }),
      row("debtCostsTotal", "Debt costs", [300_000, 500_000, 200_000], { inBudgetChart: true }),
      row("firstYearInterestTotal", "Interest the first year", [1_800_000, 3_000_000, 1_200_000]),
      row("budget.available", "Available", [3_500_000, 3_300_000, null]),
      row("budget.savings.amount", "Savings", [600_000, 600_000, 0], { inBudgetChart: true }),
      row(
        "budget.categories.cat-food.amount",
        "category cat-food",
        [1_100_000, 1_000_000, -100_000],
        {
          inBudgetChart: true,
          edited: true,
        },
      ),
      row("budget.categories.cat-other.amount", "category cat-other", [400_000, 400_000, 0], {
        inBudgetChart: true,
      }),
      row("budget.unallocated", "Unallocated", [1_400_000, 1_300_000, null]),
      row("budget.shortfall", "Shortfall", [0, 0, 0], { inBudgetChart: true }),
    ],
    lending: {
      baseline: [check("stress-test", "stress-test", "pass", 0, 250_000)],
      scenario: [
        check("stress-test", "stress-test", "pass", 0, 50_000),
        check(
          "loan-to-value.new-loan-1",
          "loan-to-value: new-loan-1",
          "pass",
          63_750_000,
          60_000_000,
        ),
      ],
    },
    deduction: amount(264_000),
    ...over,
  };
}

// ---- The page ----

export const SCN = "scn-0011223344556677";
export const SOURCE = `/scenarios/${SCN}/evaluation`;
export const PREVIEW_EDITS = `/scenarios/${SCN}/preview/edits`;
export const CSRF = "synthetic-csrf-token-0123456789abcdefABCDEF_-";

export type PageOver = {
  /** False: no preview panel and no `data-preview` (a page without the script). */
  readonly panel?: boolean;
  readonly source?: string;
  readonly preview?: string;
};

/** The compare page's edits form and preview panel as the server renders them (SPEC § Client scripts, Pages). */
export function comparePage(over: PageOver = {}): Tree {
  const panel = over.panel ?? true;
  const input = (label: string, name: string, value = ""): Tree => [
    "label",
    {},
    label,
    ["input", { type: "text", name, value }],
  ];
  const form: Tree = [
    "form",
    {
      method: "post",
      action: `/scenarios/${SCN}/edits`,
      ...(panel ? { "data-preview": over.preview ?? PREVIEW_EDITS } : {}),
    },
    ["input", { type: "hidden", name: "csrf", value: CSRF }],
    ["input", { type: "hidden", name: "revision", value: "2" }],
    input("Savings", "savings"),
    input("category cat-food", "category.cat-food", "10 000,00"),
    input("category cat-other", "category.cat-other"),
    ["button", { type: "submit" }, "Save edits"],
  ];
  const section: Tree = [
    "section",
    {
      id: "preview",
      class: "preview",
      "data-preview-source": over.source ?? SOURCE,
      hidden: "",
    },
    ["h2", {}, "Preview"],
    ["p", {}, DISCLAIMER],
    ["div", { "data-preview-body": "" }],
  ];
  return [
    "html",
    { lang: "en" },
    ["head", {}, ["title", {}, "Example"]],
    ["body", {}, ["main", {}, ["h1", {}, "Example"], form, ...(panel ? [section] : [])]],
  ];
}

/** `new URLSearchParams(new FormData(form))` for the fake form: named inputs in document order. */
export function formBody(form: FakeElement): string {
  const pairs = form
    .querySelectorAll("input[name], select[name], textarea[name]")
    .map((e): [string, string] => [e.getAttribute("name") ?? "", e.value]);
  return new URLSearchParams(pairs).toString();
}

export type Client = {
  readonly doc: FakeDocument;
  readonly clock: FakeClock;
  readonly net: FakeFetch;
  /** The leave listeners the client added (T110). */
  readonly leaving: FakeLeave;
  readonly panel: () => FakeElement;
  readonly form: () => FakeElement;
  readonly input: (name: string) => FakeElement;
  /** Types `value` into the named input at the clock's current time. */
  readonly type: (name: string, value: string, event?: "input" | "change") => void;
};

/** Starts the client on a fake page; nothing is answered yet. */
export function startClient(over: PageOver = {}, tree: Tree = comparePage(over)): Client {
  const doc = new FakeDocument(tree);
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
  const input = (name: string): FakeElement => doc.one(`input[name="${name}"]`);
  return {
    doc,
    clock,
    net,
    leaving,
    panel: () => doc.one("#preview"),
    form: () => doc.one("form"),
    input,
    type: (name, value, event = "input") => {
      const element = input(name);
      element.value = value;
      fire(element, event);
    },
  };
}

/** The request at `index`; throws (test failure) when it was not sent. */
export function call(c: Client, index: number): FetchCall {
  const found = c.net.calls[index];
  if (found === undefined)
    throw new Error(`request ${String(index)} was not sent (${String(c.net.calls.length)} sent)`);
  return found;
}

/** Answers a request with a preview response and lets the client show it. */
export async function answer(
  c: Client,
  index: number,
  body: PreviewResponse,
  status = 200,
): Promise<void> {
  call(c, index).answer(JSON.stringify(body), status);
  await settle();
}

/** Starts the client and answers its first GET with `body`. */
export async function shown(
  body: PreviewResponse = result(),
  over: PageOver = {},
): Promise<Client> {
  const c = startClient(over);
  await settle();
  await answer(c, 0, body);
  return c;
}

/** A request header by name in any letter case. */
export function headerOf(
  init: { readonly headers?: Readonly<Record<string, string>> },
  name: string,
) {
  const found = Object.entries(init.headers ?? {}).filter(([k]) => k.toLowerCase() === name);
  return found.length === 1 ? (found[0]?.[1] ?? null) : null;
}

// ---- Reading the panel ----

export const body = (c: Client): FakeElement => c.doc.one("[data-preview-body]");

/** The data rows of the key-figures table: every `tr` but the header row (the one with `th` "Baseline"). */
export function tableRows(c: Client): FakeElement[] {
  const tables = body(c).querySelectorAll("table");
  if (tables.length !== 1) throw new Error(`expected one table, found ${String(tables.length)}`);
  const [table] = tables as [FakeElement];
  return table
    .querySelectorAll("tr")
    .filter((tr) => !tr.querySelectorAll("th").some((th) => th.textContent === "Baseline"));
}

/** The chart with this `aria-label`. */
export function chart(c: Client, label: string): FakeElement {
  const found = body(c)
    .querySelectorAll("svg")
    .filter((s) => s.getAttribute("aria-label") === label);
  const [only] = found;
  if (only === undefined || found.length > 1)
    throw new Error(`expected one chart "${label}", found ${String(found.length)}`);
  return only;
}

/** A bar: an element with a `width` and a `title` child. */
export type Bar = {
  readonly element: FakeElement;
  readonly title: string;
  readonly x: number;
  readonly width: number;
};

export function bars(svg: FakeElement): Bar[] {
  return svg
    .descendants()
    .filter((e) => e.hasAttribute("width") && e.children.some((k) => k.localName === "title"))
    .map((element) => ({
      element,
      title: element.children.find((k) => k.localName === "title")?.textContent ?? "",
      x: Number(element.getAttribute("x")),
      width: Number(element.getAttribute("width")),
    }));
}

/** The `line` elements with class `limit`. */
export const limitLines = (svg: FakeElement): FakeElement[] =>
  svg
    .descendants()
    .filter(
      (e) =>
        e.localName === "line" && (e.getAttribute("class") ?? "").split(/\s+/).includes("limit"),
    );

/** `g` elements with no `g` above them inside the chart, that hold something for `keep`. */
export function topGroups(svg: FakeElement, keep: (g: FakeElement) => boolean): FakeElement[] {
  const inGroup = (e: FakeElement): boolean => {
    for (let p = e.parent; p !== null && p !== svg; p = p.parent)
      if (p.localName === "g") return true;
    return false;
  };
  return svg.descendants().filter((e) => e.localName === "g" && !inGroup(e) && keep(e));
}

/** Every text node in the panel that is not empty or only white space. */
export const panelTexts = (c: Client): string[] =>
  c
    .panel()
    .texts()
    .filter((t) => t.trim() !== "");

export function hasAncestor(e: FakeElement, tag: string): boolean {
  for (let p = e.parent; p !== null; p = p.parent) if (p.localName === tag) return true;
  return false;
}

/**
 * W59: each text node in the panel is a fixed text, a string of the response, or one of the stated
 * compositions (bar titles and status texts). At most two other text nodes are allowed, made of words
 * only (no digit): the deduction line's label and the table's first column header, which the SPEC does
 * not word (SPEC-QUESTION in the task file).
 */
export function expectOnlyAllowedTexts(c: Client, r: ResultResponse): void {
  const allowed = new Set<string>(FIXED_TEXTS);
  for (const w of r.rows) {
    allowed.add(w.heading);
    for (const a of [w.baseline, w.scenario, w.difference]) if (a !== null) allowed.add(a.text);
    if (w.baseline !== null) allowed.add(`${w.heading}, Baseline: ${w.baseline.text}`);
    if (w.scenario !== null) allowed.add(`${w.heading}, Scenario: ${w.scenario.text}`);
  }
  const sides = [
    ["Baseline", r.lending.baseline],
    ["Scenario", r.lending.scenario],
  ] as const;
  for (const [side, checks] of sides)
    for (const k of checks) {
      allowed.add(k.heading);
      allowed.add(`${side}: ${k.status}`);
      allowed.add(`${k.heading}, ${side}: ${k.actual.text} (limit ${k.limit.text})`);
    }
  if (r.deduction !== null) allowed.add(r.deduction.text);
  const other = panelTexts(c).filter((t) => !allowed.has(t));
  expect(other.length, other.join(" | ")).toBeLessThanOrEqual(2);
  for (const t of other) expect(t).toMatch(/^[A-Z][a-z]*(?: [a-z]+)*:?$/);
}
