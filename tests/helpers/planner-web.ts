// Shared helpers for the planner-web Local server tests (src/planner-web/planner-web.*.test.ts, T031).
// Test code only: an in-memory scenario repository, a baseline source, a clock, seeded random bytes, and
// the settings of src/planner-web/SPEC.md § Synthetic examples. Every value is invented.
import { createHash } from "node:crypto";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { MoneyResult } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner
import {
  type BudgetEdits,
  type Change,
  type Evaluation,
  evaluateScenario,
  type Plan,
  type PlannerContext,
  type PlannerOptions,
  type Scenario,
  type ScenarioEvaluation,
  serialiseScenario,
} from "../../src/planner/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/planner-web
import {
  type BaselineReadError,
  createPlannerWeb,
  type InvestmentEntryRepository,
  type LogEntry,
  type PlannerWeb,
  type PlannerWebDeps,
  type PlannerWebSettings,
  type RepositoryError,
  type ScenarioRecord,
  type ScenarioRepository,
  type WebRequest,
  type WebResponse,
} from "../../src/planner-web/index.js";
// eslint-disable-next-line no-restricted-imports -- index.ts does not export the types of the stored baseline (T132)
import type { StoredBaselineSource } from "../../src/planner-web/types.js";
import { control, elements, formsTo, type HtmlElement, parsePage, textContent } from "./html.js";
import { fund, IO, noFund, stored, TODAY } from "./investments.js";
import { readJson } from "./json.js";
import type { ResultResponse } from "./planner-web-client.js";
import {
  baselineB,
  changeA,
  m,
  nok,
  optionsB,
  pct,
  plannerData,
  syntheticRules,
} from "./planner.js";

// ---- Constants of the SPEC, written out here on purpose ----

export const PORT = 8790;
export const HOST = `127.0.0.1:${String(PORT)}`;
export const IDLE_MINUTES = 30;
export const IDLE_MS = IDLE_MINUTES * 60_000;
export const MAX_BODY_BYTES = 65_536;
export const NBSP = "\u00a0";

export const SETTINGS: PlannerWebSettings = {
  port: PORT,
  allowedHosts: ["planner.example"],
  sessionIdleMinutes: IDLE_MINUTES,
  cookieSecure: false,
};

/** The SPEC's table of headers that every response carries (W4 as amended by T039: the T039 CSP). */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy":
    "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "cache-control": "no-store",
  "x-frame-options": "DENY",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
};

export const SCN = "scn-0011223344556677";
export const SCN_2 = "scn-8899aabbccddeeff";
/** Never stored by a test. */
export const SCN_MISSING = "scn-ffffffffffffffff";

// ---- Fakes ----

export type WriteCall =
  | { readonly op: "create"; readonly id: string; readonly document: unknown }
  | {
      readonly op: "update";
      readonly id: string;
      readonly revision: number;
      readonly document: unknown;
    }
  | { readonly op: "remove"; readonly id: string; readonly revision: number };

type Operation = "list" | "get" | "create" | "update" | "remove";

/** What a JSON store gives back: no undefined values, no shared objects. */
const asStored = (document: unknown): unknown => JSON.parse(JSON.stringify(document)) as unknown;

/** A scenario repository in memory, with a spy on the writes and errors on demand. */
export class MemoryScenarios implements ScenarioRepository {
  readonly #records = new Map<string, ScenarioRecord>();
  /** Every call of create, update and remove, the ones that fail included. */
  readonly writes: WriteCall[] = [];
  /** An error to answer, or an exception to reject with, per operation. */
  readonly failures: Partial<Record<Operation, RepositoryError | Error>> = {};

  #answer<T>(
    op: Operation,
    run: () => MoneyResult<T, RepositoryError>,
  ): Promise<MoneyResult<T, RepositoryError>> {
    const failure = this.failures[op];
    if (failure instanceof Error) return Promise.reject(failure);
    return Promise.resolve(failure === undefined ? run() : { ok: false, error: failure });
  }

  #matching(id: string, revision: number): RepositoryError | null {
    const record = this.#records.get(id);
    if (record === undefined) return { kind: "not-found" };
    return record.revision === revision ? null : { kind: "revision-conflict" };
  }

  #save(
    id: string,
    revision: number,
    document: unknown,
  ): MoneyResult<ScenarioRecord, RepositoryError> {
    const value = { id, revision, document: asStored(document) };
    this.#records.set(id, value);
    return { ok: true, value };
  }

  list(): Promise<MoneyResult<readonly ScenarioRecord[], RepositoryError>> {
    return this.#answer("list", () => ({ ok: true, value: this.all() }));
  }

  get(id: string): Promise<MoneyResult<ScenarioRecord, RepositoryError>> {
    return this.#answer("get", () => {
      const value = this.#records.get(id);
      return value === undefined
        ? { ok: false, error: { kind: "not-found" } }
        : { ok: true, value: structuredClone(value) };
    });
  }

  create(id: string, document: unknown): Promise<MoneyResult<ScenarioRecord, RepositoryError>> {
    this.writes.push({ op: "create", id, document });
    return this.#answer("create", () =>
      this.#records.has(id)
        ? { ok: false, error: { kind: "already-exists" } }
        : this.#save(id, 1, document),
    );
  }

  update(
    id: string,
    revision: number,
    document: unknown,
  ): Promise<MoneyResult<ScenarioRecord, RepositoryError>> {
    this.writes.push({ op: "update", id, revision, document });
    return this.#answer("update", () => {
      const error = this.#matching(id, revision);
      return error === null ? this.#save(id, revision + 1, document) : { ok: false, error };
    });
  }

  remove(id: string, revision: number): Promise<MoneyResult<null, RepositoryError>> {
    this.writes.push({ op: "remove", id, revision });
    return this.#answer("remove", () => {
      const error = this.#matching(id, revision);
      if (error !== null) return { ok: false, error };
      this.#records.delete(id);
      return { ok: true, value: null };
    });
  }

  /** Puts a record in place without a write call. */
  seed(id: string, document: unknown, revision = 1): void {
    this.#save(id, revision, document);
  }

  /** Every stored record, sorted by id, as a copy. */
  all(): ScenarioRecord[] {
    return structuredClone([...this.#records.values()]).sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  /** The stored record; throws (test bug or missing write) when there is none. */
  stored(id: string): ScenarioRecord {
    const record = this.#records.get(id);
    if (record === undefined) throw new Error(`no stored scenario ${id}`);
    return structuredClone(record);
  }
}

/** Investment entries in memory (T141), with a spy on both calls and an error on demand. */
export class MemoryInvestments implements InvestmentEntryRepository {
  /** What `list` gives. A test may replace it between two requests. */
  documents: readonly unknown[];
  /** Every call, the ones that fail included. */
  readonly calls: ("list" | "add")[] = [];
  /** The documents of each call of `add`, the ones that fail included (T216). */
  readonly added: (readonly unknown[])[] = [];
  /** An error to answer, or an exception to reject with. */
  failure: RepositoryError | Error | null = null;
  /** The same for `add` alone, so that `list` still works (T216). */
  addFailure: RepositoryError | Error | null = null;

  constructor(documents: readonly unknown[] = []) {
    this.documents = documents;
  }

  #answer<T>(
    run: () => T,
    failure: RepositoryError | Error | null,
  ): Promise<MoneyResult<T, RepositoryError>> {
    if (failure instanceof Error) return Promise.reject(failure);
    return Promise.resolve(
      failure === null ? { ok: true, value: run() } : { ok: false, error: failure },
    );
  }

  list(): Promise<MoneyResult<readonly unknown[], RepositoryError>> {
    this.calls.push("list");
    return this.#answer(() => this.documents.map(asStored), this.failure);
  }

  add(documents: readonly unknown[]): Promise<MoneyResult<null, RepositoryError>> {
    this.calls.push("add");
    this.added.push(documents.map(asStored));
    return this.#answer(() => {
      this.documents = [...this.documents, ...documents.map(asStored)];
      return null;
    }, this.failure ?? this.addFailure);
  }
}

/** The baseline B document (fixtures/planner-web/baseline-b.json), as a fresh copy. */
export const baselineDocumentB = (): unknown => readJson("fixtures/planner-web/baseline-b.json");

let sharedContext: PlannerContext | null = null;
/** The planner's synthetic facts, tax year and withholding table. */
export function syntheticContext(): PlannerContext {
  sharedContext ??= { data: plannerData(), withholdingRules: syntheticRules() };
  return sharedContext;
}

export type Harness = {
  readonly web: PlannerWeb;
  readonly repo: MemoryScenarios;
  readonly investments: MemoryInvestments;
  /** Every announced access link, oldest first. */
  readonly announced: string[];
  readonly logs: LogEntry[];
  readonly clock: { now: number };
  /** What `today` gives (an Error is thrown), and how often it was called (T216). */
  readonly today: { day: string | Error; calls: number };
  /** What the baseline source answers (an Error rejects), and how often it was called. */
  readonly baseline: { reads: number; answer: MoneyResult<unknown, BaselineReadError> | Error };
  /** 16 hex digits each: the next answers to `randomBytes(8)`, before the seeded generator is used. */
  readonly nextIds: string[];
  /** Every answer of `randomBytes`, in order. */
  readonly draws: Uint8Array[];
  readonly context: PlannerContext;
  readonly options: PlannerOptions;
  readonly settings: PlannerWebSettings;
};

export type HarnessOver = {
  readonly settings?: Partial<PlannerWebSettings>;
  readonly context?: PlannerContext;
  readonly options?: PlannerOptions;
  readonly baseline?: unknown;
  /** The stored part of the baseline (T132). Left out, the file is the whole baseline. */
  readonly stored?: StoredBaselineSource;
  /** The stored investment entries (T141); none when left out. */
  readonly investments?: readonly unknown[];
};

/** A started handler on baseline B with the SPEC's settings, the clock at 0 and no scenarios. */
export function setUp(over: HarnessOver = {}): Harness {
  const h = setUpUnstarted(over);
  h.web.start();
  return h;
}

export function setUpUnstarted(over: HarnessOver = {}): Harness {
  const repo = new MemoryScenarios();
  const investments = new MemoryInvestments(over.investments);
  const announced: string[] = [];
  const logs: LogEntry[] = [];
  const clock = { now: 0 };
  const today: Harness["today"] = { day: TODAY, calls: 0 };
  const baseline: Harness["baseline"] = {
    reads: 0,
    answer: { ok: true, value: over.baseline ?? baselineDocumentB() },
  };
  const nextIds: string[] = [];
  const draws: Uint8Array[] = [];
  const context = over.context ?? syntheticContext();
  const options = over.options ?? optionsB();
  const settings = { ...SETTINGS, ...over.settings };
  const deps: PlannerWebDeps & { readonly today: () => string } = {
    scenarios: repo,
    investmentEntries: investments,
    baseline: () => {
      baseline.reads += 1;
      const { answer } = baseline;
      return answer instanceof Error
        ? Promise.reject(answer)
        : Promise.resolve(structuredClone(answer));
    },
    ...(over.stored === undefined ? {} : { stored: over.stored }),
    context,
    options,
    settings,
    now: () => clock.now,
    today: () => {
      today.calls += 1;
      if (today.day instanceof Error) throw today.day;
      return today.day;
    },
    randomBytes: (n) => {
      const scripted = n === 8 ? nextIds.shift() : undefined;
      const seed = createHash("sha512")
        .update(`synthetic ${String(draws.length)}`)
        .digest();
      const bytes = scripted === undefined ? seed.subarray(0, n) : Buffer.from(scripted, "hex");
      if (bytes.length !== n) throw new Error(`test setup: no ${String(n)} random bytes`);
      draws.push(Uint8Array.from(bytes));
      return Uint8Array.from(bytes);
    },
    announce: (url) => announced.push(url),
    log: (entry) => logs.push(entry),
  };
  return {
    web: createPlannerWeb(deps),
    repo,
    investments,
    announced,
    logs,
    clock,
    today,
    baseline,
    nextIds,
    draws,
    context,
    options,
    settings,
  };
}

export const baselineFails = (h: Harness, kind: BaselineReadError["kind"]): void => {
  h.baseline.answer = { ok: false, error: { kind } };
};

// ---- Requests ----

export type Session = {
  /** The `cookie` header value, `planner_session=<id>`. */
  readonly cookie: string;
  readonly csrf: string;
};

/** Form fields by name. */
export type Fields = Readonly<Record<string, string>>;
export type Headers = Readonly<Record<string, string | undefined>>;

export const FORM_TYPE = "application/x-www-form-urlencoded";
const NO_BODY = new Uint8Array();

export const encodeFields = (fields: Fields): string =>
  new URLSearchParams(Object.entries(fields)).toString();

/** A request with the loopback host and the session's cookie; `headers` replaces or (undefined) removes one. */
export function request(
  method: string,
  target: string,
  session: Session | null,
  headers: Headers = {},
  body: string | Uint8Array = NO_BODY,
): WebRequest {
  return {
    method,
    target,
    headers: { host: HOST, ...(session === null ? {} : { cookie: session.cookie }), ...headers },
    body: typeof body === "string" ? new TextEncoder().encode(body) : body,
  };
}

export const getRequest = (
  target: string,
  session: Session | null = null,
  headers: Headers = {},
): WebRequest => request("GET", target, session, headers);

/** A form post. The session's `csrf` is added, unless `fields` has its own. */
export function postRequest(
  target: string,
  fields: Fields,
  session: Session | null = null,
  headers: Headers = {},
): WebRequest {
  const token = session === null ? {} : { csrf: session.csrf };
  const body = encodeFields({ ...token, ...fields });
  return request("POST", target, session, { "content-type": FORM_TYPE, ...headers }, body);
}

export const get = (
  h: Harness,
  target: string,
  session: Session | null = null,
  headers: Headers = {},
): Promise<WebResponse> => h.web.handle(getRequest(target, session, headers));

export const post = (
  h: Harness,
  target: string,
  fields: Fields,
  session: Session | null = null,
  headers: Headers = {},
): Promise<WebResponse> => h.web.handle(postRequest(target, fields, session, headers));

/** A response header by its name in any letter case; null when it is not sent. */
export function header(response: WebResponse, name: string): string | null {
  const found = Object.entries(response.headers).filter(([key]) => key.toLowerCase() === name);
  if (found.length > 1) throw new Error(`two ${name} headers`);
  return found[0]?.[1] ?? null;
}

/** Path and query of the newest access link. */
export function pendingLogin(h: Harness): string {
  const link = h.announced.at(-1);
  if (link === undefined) throw new Error("no access link was announced");
  const url = new URL(link);
  return `${url.pathname}${url.search}`;
}

/** The session cookie of a login response, as a `cookie` header value. */
export function cookieOf(response: WebResponse): string {
  const cookie = /^planner_session=[^;]+/.exec(header(response, "set-cookie") ?? "")?.[0];
  if (cookie === undefined) throw new Error("the response sets no session cookie");
  return cookie;
}

/** Logs in with the pending link (and the cookie of `previous`, if any) and reads the CSRF token off the list page. */
export async function signIn(h: Harness, previous: Session | null = null): Promise<Session> {
  const response = await get(h, pendingLogin(h), previous);
  expect(response.status, "login with the pending token").toBe(303);
  const cookie = cookieOf(response);
  const page = parsePage((await get(h, "/", { cookie, csrf: "" })).body);
  const [logout] = formsTo(page, "/logout");
  if (logout === undefined) throw new Error("the list page has no logout form");
  return { cookie, csrf: control(logout, "csrf").value };
}

/** A started handler with one live session. */
export async function signedIn(over: HarnessOver = {}): Promise<{ h: Harness; s: Session }> {
  const h = setUp(over);
  return { h, s: await signIn(h) };
}

/** The page of a 200 response. */
export async function page(h: Harness, target: string, s: Session): Promise<HtmlElement> {
  const response = await get(h, target, s);
  expect(response.status, `GET ${target}`).toBe(200);
  return parsePage(response.body);
}

// ---- Scenarios ----

export const at = (id: string, rest = ""): string => `/scenarios/${id}${rest}`;

export const scenario = (over: Partial<Scenario> = {}): Scenario => ({
  id: SCN,
  name: "Example",
  changes: [],
  edits: {},
  ...over,
});

/** Stores a scenario without a write call and gives it back. */
export function seed(h: Harness, over: Partial<Scenario> = {}, revision = 1): Scenario {
  const value = scenario(over);
  h.repo.seed(value.id, serialiseScenario(value), revision);
  return value;
}

export type ChangeKind = Change["kind"];

/** One valid post per change kind with every field of the SPEC's change-form table, and the change it makes on baseline B. */
export const CHANGE_POSTS: Readonly<
  Record<ChangeKind, { readonly fields: Readonly<Record<string, string>>; readonly change: Change }>
> = {
  "add-loan": {
    fields: {
      label: "home",
      principal: "600 000",
      rate: "0",
      amortisation: "serial",
      term_months: "300",
      fee: "0",
      property_value: "750 000",
      other_secured_debt: "",
    },
    change: changeA({ id: "new-loan-1" }),
  },
  "set-rate": {
    fields: { target: "debt-001", rate: "5,25" },
    change: { kind: "set-rate", debtId: "debt-001", annualRate: pct("5.25") },
  },
  "remove-debt": {
    fields: { target: "debt-001" },
    change: { kind: "remove-debt", debtId: "debt-001" },
  },
  "add-income": {
    fields: {
      label: "new job",
      gross_monthly: "50 000",
      card_method: "percent",
      table_number: "",
      card_percent: "30",
    },
    change: {
      kind: "add-income",
      id: "new-income-1",
      label: "new job",
      grossMonthly: nok(50_000),
      card: { method: "percent", percent: pct("30") },
    },
  },
  "remove-income": {
    fields: { target: "inc-001" },
    change: { kind: "remove-income", incomeId: "inc-001" },
  },
  "add-fixed-cost": {
    fields: { label: "new cost", monthly: "1 234,56" },
    change: { kind: "add-fixed-cost", id: "new-cost-1", label: "new cost", monthly: m(123_456) },
  },
  "set-fixed-cost": {
    fields: { target: "fc-housing", monthly: "12 000" },
    change: { kind: "set-fixed-cost", fixedCostId: "fc-housing", monthly: nok(12_000) },
  },
  "remove-fixed-cost": {
    fields: { target: "fc-insurance" },
    change: { kind: "remove-fixed-cost", fixedCostId: "fc-insurance" },
  },
  "set-borrower": {
    fields: { target: "b2", gross_yearly: "450 000", other_debt: "100 000" },
    change: {
      kind: "set-borrower",
      id: "b2",
      grossYearlyIncome: nok(450_000),
      otherDebt: nok(100_000),
    },
  },
  "remove-borrower": {
    fields: { target: "b1" },
    change: { kind: "remove-borrower", borrowerId: "b1" },
  },
};
export const CHANGE_KINDS = Object.keys(CHANGE_POSTS) as ChangeKind[];

/** Every POST route that works on a scenario with one change or more, with valid fields for revision 1. */
export const postRoutes = (id: string): readonly (readonly [string, string, Fields])[] => [
  ["create", "/scenarios", { name: "Another" }],
  ["rename", at(id, "/rename"), { name: "Renamed", revision: "1" }],
  ["duplicate", at(id, "/duplicate"), { name: "Copy" }],
  ["delete", at(id, "/delete"), { revision: "1" }],
  ["change-add", at(id, "/changes"), { kind: "remove-debt", target: "debt-001", revision: "1" }],
  ["change-delete", at(id, "/changes/0/delete"), { revision: "1" }],
  ["change-move", at(id, "/changes/0/move"), { direction: "down", revision: "1" }],
  ["edits", at(id, "/edits"), { savings: "6 000", revision: "1" }],
];

/** Two fixed costs, so that a change can be moved either way. */
export const TWO_COSTS: readonly Change[] = [
  { kind: "add-fixed-cost", id: "new-cost-1", label: "first cost", monthly: m(100_100) },
  { kind: "add-fixed-cost", id: "new-cost-2", label: "second cost", monthly: m(200_200) },
];

// ---- Expected page values ----

/** The SPEC's display form of øre, written independently of the module: "-12 600,00 kr" with U+00A0. */
export function kr(amount: number): string {
  const digits = String(Math.abs(amount)).padStart(3, "0");
  const groups = digits.slice(0, -2).replace(/\B(?=(?:\d{3})+$)/g, NBSP);
  return `${amount < 0 ? "-" : ""}${groups},${digits.slice(-2)}${NBSP}kr`;
}

/** The SPEC's whole-krone form (T043), written independently: the nearest krone, half away from zero. */
export function wholeKr(amount: number): string {
  const krone = (BigInt(Math.abs(amount)) + 50n) / 100n;
  const groups = String(krone).replace(/\B(?=(?:\d{3})+$)/g, NBSP);
  return `${amount < 0 && krone > 0n ? "-" : ""}${groups}${NBSP}kr`;
}

const withPlus = (amount: number, text: string): string => (amount > 0 ? `+${text}` : text);

/** The SPEC's form of a difference with øre (T043). */
export const krDifference = (amount: number): string =>
  amount === 0 ? "No change" : withPlus(amount, kr(amount));

/** The SPEC's form of a difference in whole kroner (T043). */
export function wholeKrDifference(amount: number): string {
  if (amount === 0) return "No change";
  return Math.abs(amount) < 50 ? `Under 1${NBSP}kr` : withPlus(amount, wholeKr(amount));
}

const cellText = (amount: number | null): string => (amount === null ? "-" : kr(amount));

function evaluationCells(side: string, e: Evaluation): [string, number | null][] {
  return [
    ...e.incomes.flatMap(({ id, gross, withholding, net }): [string, number | null][] =>
      Object.entries({ gross, withholding, net }).map(([k, v]) => [`incomes.${id}.${k}`, v]),
    ),
    ...e.debts.flatMap((debt) =>
      Object.entries(debt).flatMap(([k, v]): [string, number | null][] =>
        typeof v === "string" ? [] : [[`debts.${debt.id}.${k}`, v]],
      ),
    ),
    ...(["netIncome", "fixedCostsTotal", "debtCostsTotal", "firstYearInterestTotal"] as const).map(
      (k): [string, number] => [k, e[k]],
    ),
    ...(["available", "unallocated", "shortfall"] as const).map((k): [string, number] => [
      `budget.${k}`,
      e.budget[k],
    ]),
    ...[
      ["savings", e.budget.savings] as const,
      ...e.budget.categories.map((c) => [`categories.${c.id}`, c] as const),
    ].flatMap(([path, line]): [string, number | null][] => [
      [`budget.${path}.amount`, line.amount],
      [`budget.${path}.pastAverage`, line.pastAverage],
    ]),
    ...e.lending.flatMap((c): [string, number | null][] => {
      const path = `lending.${c.rule}${c.subject === null ? "" : `.${c.subject}`}`;
      return [
        [`${path}.limit`, c.limit],
        [`${path}.actual`, c.actual],
      ];
    }),
  ].map(([path, amount]) => [`${side}.${path}`, amount]);
}

/**
 * Scenario minus baseline for every `difference` path, worked out here from the two sides, so that a
 * field the planner leaves out is missed (T043).
 */
export function differenceCells({ baseline, scenario }: ScenarioEvaluation): [string, number][] {
  const change = (amount: (e: Evaluation) => number): number => amount(scenario) - amount(baseline);
  return [
    ["difference.netIncome", change((e) => e.netIncome)],
    ["difference.fixedCostsTotal", change((e) => e.fixedCostsTotal)],
    ["difference.debtCostsTotal", change((e) => e.debtCostsTotal)],
    ["difference.firstYearInterestTotal", change((e) => e.firstYearInterestTotal)],
    ["difference.available", change((e) => e.budget.available)],
    ["difference.savings", change((e) => e.budget.savings.amount)],
    ...baseline.budget.categories.map(({ id }): [string, number] => [
      `difference.categories.${id}.amount`,
      change((e) => e.budget.categories.find((c) => c.id === id)?.amount ?? NaN),
    ]),
    ["difference.unallocated", change((e) => e.budget.unallocated)],
    ["difference.shortfall", change((e) => e.budget.shortfall)],
  ];
}

/**
 * Every `data-value` path the SPEC asks for, with its text: øre on both sides, a sign or "No change" for a
 * difference, and whole kroner for the deduction (W18 and W66, as amended by T043).
 */
export function expectedCells(ev: ScenarioEvaluation): Record<string, string> {
  const texts: [string, string][] = [
    ...[
      ...evaluationCells("baseline", ev.baseline),
      ...evaluationCells("scenario", ev.scenario),
    ].map(([path, amount]): [string, string] => [path, cellText(amount)]),
    ...differenceCells(ev).map(([path, amount]): [string, string] => [path, krDifference(amount)]),
  ];
  if (ev.interestDeduction.status === "estimate")
    texts.push(["interestDeduction.yearly", wholeKr(ev.interestDeduction.yearly)]);
  return Object.fromEntries(texts);
}

/** What the planner gives for a scenario on the harness's data and baseline B (or `plan`). */
export const evaluated = (h: Harness, s: Scenario, plan: Plan = baselineB()) =>
  evaluateScenario(h.context, plan, s, h.options);

/** Elements with `data-value`, by path. */
export const cellElements = (root: HtmlElement): [string, HtmlElement][] =>
  elements(root).flatMap((e): [string, HtmlElement][] => {
    const path = e.attrs.get("data-value");
    return path === undefined ? [] : [[path, e]];
  });

/** The exact text of every `data-value` element by path; a path shown twice must have one text. */
export function cells(root: HtmlElement): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [path, element] of cellElements(root)) {
    const text = textContent(element);
    if (found[path] !== undefined && found[path] !== text)
      throw new Error(`two texts for ${path}: ${found[path]} and ${text}`);
    found[path] = text;
  }
  return found;
}

/** A preview row's path in the compare page's `difference` elements. */
export function differencePath(key: string): string {
  if (key === "budget.savings.amount") return "difference.savings";
  return `difference.${key.startsWith("budget.") ? key.slice("budget.".length) : key}`;
}

/**
 * W53 as amended by T043: every `ore` of `r`, in the compare page's form, is the text the compare page
 * `root` shows for the same value; no row has a null difference, and `edited` matches `data-edited`.
 */
export function expectSameAsPage(r: ResultResponse, root: HtmlElement): void {
  const shown = cells(root);
  const edited = new Set(
    cellElements(root)
      .filter(([, e]) => e.attrs.get("data-edited") === "true")
      .map(([path]) => path),
  );
  for (const w of r.rows) {
    for (const side of ["baseline", "scenario"] as const) {
      const a = w[side];
      if (a === null) expect(shown, `${side}.${w.key}`).not.toHaveProperty([`${side}.${w.key}`]);
      else expect(cellText(a.ore), `${side}.${w.key}`).toBe(shown[`${side}.${w.key}`]);
    }
    const difference = w.difference?.ore ?? null;
    if (difference === null) throw new Error(`the row ${w.key} has no difference`);
    expect(krDifference(difference), w.key).toBe(shown[differencePath(w.key)]);
    expect(w.edited, w.key).toBe(edited.has(`scenario.${w.key}`));
  }
  for (const side of ["baseline", "scenario"] as const)
    for (const k of r.lending[side])
      for (const part of ["limit", "actual"] as const)
        expect(cellText(k[part].ore), `${side}.${k.key}.${part}`).toBe(
          shown[`${side}.lending.${k.key}.${part}`],
        );
  const deduction = r.deduction?.ore ?? null;
  expect(deduction === null ? null : wholeKr(deduction)).toBe(
    shown["interestDeduction.yearly"] ?? null,
  );
}

/** W70: every text of `r` is the whole-krone form of its `ore`: with a sign for a row's difference, or "-" for null. */
export function expectWholeKroneTexts(r: ResultResponse): void {
  const whole = (ore: number | null): string => (ore === null ? "-" : wholeKr(ore));
  const checks = [...r.lending.baseline, ...r.lending.scenario];
  for (const a of [
    ...r.rows.flatMap((w) => [w.baseline, w.scenario]),
    ...checks.flatMap((k) => [k.limit, k.actual]),
    r.deduction,
  ])
    if (a !== null) expect(a).toEqual({ ore: a.ore, text: whole(a.ore) });
  for (const { key, difference: d } of r.rows)
    expect(d, key).toEqual({ ore: d?.ore, text: wholeKrDifference(d?.ore ?? NaN) });
}

export const lockedFood = (amount: number): BudgetEdits => ({
  categories: { "cat-food": m(amount) },
});

// ---- Checks that hold for every response ----

/** W4: exactly the SPEC's security headers, the right content type, and no server banner. */
export function expectSecurityHeaders(response: WebResponse, name = ""): void {
  for (const [key, value] of Object.entries(SECURITY_HEADERS))
    expect(header(response, key), `${name}: ${key}`).toBe(value);
  for (const key of ["server", "x-powered-by"])
    expect(header(response, key), `${name}: ${key}`).toBeNull();
}

/** The one script element a page may have (W16 as amended by T039; SPEC § Interactive pages). */
export const CLIENT_SCRIPT = '<script type="module" src="/client/planner.js"></script>';

/**
 * W16: no style, event attribute or outside URL in the markup; links, sources and actions are local
 * paths. Amended by T039: at most one script element, exactly CLIENT_SCRIPT, as a child of `head`.
 */
export function expectSafePage(body: string, name = ""): void {
  const root = parsePage(body);
  const scripts = elements(root, "script");
  expect(scripts.length, `${name}: script elements`).toBeLessThanOrEqual(1);
  for (const script of scripts) {
    expect(script.parent?.tag, `${name}: the script's parent`).toBe("head");
    expect([...script.attrs], `${name}: the script's attributes`).toEqual([
      ["type", "module"],
      ["src", "/client/planner.js"],
    ]);
    expect(script.children, `${name}: the script's content`).toEqual([]);
  }
  expect(body.split("<script").length - 1, `${name}: <script in the body text`).toBe(
    scripts.length,
  );
  for (const element of [root, ...elements(root)]) {
    expect(["style", "base", "iframe", "object", "embed"], name).not.toContain(element.tag);
    for (const [key, value] of element.attrs) {
      expect(key, `${name}: <${element.tag}>`).not.toMatch(/^(?:on.*|style|srcdoc|http-equiv)$/);
      if (["href", "src", "action", "formaction", "srcset", "poster"].includes(key))
        expect(value, `${name}: <${element.tag} ${key}>`).toMatch(/^\/(?![/\\])/);
    }
  }
}

// ---- A request for every route and every status ----

/** The logged route names, with those of § Correction routes (T217), which `RouteName` does not have before T218. */
export type LoggedRoute =
  | LogEntry["route"]
  | "investment-entry-edit-form"
  | "investment-entry-edit"
  | "investment-entry-withdraw-form"
  | "investment-entry-withdraw";

export type Step = {
  readonly name: string;
  readonly request: WebRequest;
  readonly response: WebResponse;
  /** The entry that SPEC § Logging states for the case. */
  readonly expected: Omit<LogEntry, "route"> & { readonly route: LoggedRoute };
  /** What was logged during the request. */
  readonly logged: readonly LogEntry[];
  /** Repository writes made during the request. */
  readonly writes: readonly WriteCall[];
  /** Calls of the investment entries during the request (T141). */
  readonly entryCalls: readonly ("list" | "add")[];
};

/** Runs at least one request for each route, each wrong method and each error status, on one handler. */
export async function tour(): Promise<{ h: Harness; steps: Step[]; secrets: string[] }> {
  const h = setUp({ investments: [fund("A"), ...IO.IO1.entries("A")].map(stored) });
  const steps: Step[] = [];
  const secrets: string[] = [];
  const step = async (
    name: string,
    req: WebRequest,
    route: LoggedRoute,
    status: number,
    event: LogEntry["event"] = null,
  ): Promise<WebResponse> => {
    const [logsBefore, writesBefore] = [h.logs.length, h.repo.writes.length];
    const callsBefore = h.investments.calls.length;
    const response = await h.web.handle(req);
    const method = req.method === "GET" || req.method === "POST" ? req.method : "OTHER";
    steps.push({
      name,
      request: req,
      response,
      expected: { method, route, status, event },
      logged: h.logs.slice(logsBefore),
      writes: h.repo.writes.slice(writesBefore),
      entryCalls: h.investments.calls.slice(callsBefore),
    });
    return response;
  };
  seed(h, { name: "Toured", changes: TWO_COSTS });

  // Before login
  await step("list without a session", getRequest("/"), "list", 401);
  await step("investments without a session", getRequest("/investments"), "investments", 401);
  await step("login without a token", getRequest("/login"), "login", 401, "login-refused");
  await step("login, wrong token", getRequest("/login?token=no"), "login", 401, "login-refused");
  await step("login", getRequest(pendingLogin(h)), "login", 303, "login");
  await step("style", getRequest("/style.css"), "style", 200);
  const s = await signIn(h);

  // Refused before the handler
  const badHost = { host: "attacker.example" };
  await step("other host", getRequest("/", s, badHost), "unmatched", 421, "host-refused");
  await step(
    "other host, post",
    postRequest("/scenarios", { name: "x" }, s, badHost),
    "unmatched",
    421,
    "host-refused",
  );
  await step("unknown path", getRequest("/nowhere", s), "unmatched", 404);
  await step("unknown path, put", request("PUT", "/nowhere", s), "unmatched", 404);
  for (const [method, target, route] of [
    ["POST", "/login", "login"],
    ["GET", "/logout", "logout"],
    ["POST", "/style.css", "style"],
    ["DELETE", "/", "list"],
    ["GET", "/scenarios", "create"],
    ["PATCH", at(SCN), "show"],
    ["GET", at(SCN, "/rename"), "rename"],
    ["GET", at(SCN, "/duplicate"), "duplicate"],
    ["PUT", at(SCN, "/delete"), "delete-confirm"],
    ["POST", at(SCN, "/changes/new"), "change-form"],
    ["GET", at(SCN, "/changes"), "change-add"],
    ["GET", at(SCN, "/changes/0/delete"), "change-delete"],
    ["GET", at(SCN, "/changes/0/move"), "change-move"],
    ["GET", at(SCN, "/edits"), "edits"],
    ["POST", "/investments", "investments"],
    ["PUT", "/investments/funds/fund-a", "investment-fund"],
    ["DELETE", "/investments/new-fund", "investment-fund-form"],
    ["PUT", "/investments/funds/fund-a/enter/sale", "investment-entry-form"],
  ] as const)
    await step(`${method} on ${route}`, request(method, target, s), route, 405);
  const create = postRequest("/scenarios", { name: "Made" }, s);
  const json = { ...create.headers, "content-type": "application/json" };
  await step("other content type", { ...create, headers: json }, "create", 415);
  const large = new Uint8Array(MAX_BODY_BYTES + 1).fill(97);
  await step("body too large", { ...create, body: large }, "create", 413);
  const noToken = postRequest("/scenarios", { name: "Made", csrf: "" }, s);
  await step("no csrf", noToken, "create", 403, "csrf-refused");

  // Pages
  await step("list", getRequest("/", s), "list", 200);
  await step("show", getRequest(at(SCN), s), "show", 200);
  await step("show, unknown id", getRequest(at(SCN_MISSING), s), "show", 404);
  await step("delete-confirm", getRequest(at(SCN, "/delete"), s), "delete-confirm", 200);
  for (const kind of CHANGE_KINDS)
    await step(
      `change-form ${kind}`,
      getRequest(at(SCN, `/changes/new?kind=${kind}`), s),
      "change-form",
      200,
    );
  await step(
    "change-form, unknown kind",
    getRequest(at(SCN, "/changes/new?kind=no"), s),
    "change-form",
    404,
  );

  // Investments (T141)
  const overview = getRequest("/investments", s);
  const fundPage = getRequest("/investments/funds/fund-a", s);
  const entries = h.investments.documents;
  await step("investments", overview, "investments", 200);
  await step("investment-fund", fundPage, "investment-fund", 200);
  h.investments.documents = [...entries, stored(noFund("A"))];
  await step("investments, no fund", overview, "investments", 200);
  await step("investment-fund, withdrawn", fundPage, "investment-fund", 404);
  h.investments.documents = [...entries, { version: 2 }];
  await step("investments, not valid", overview, "investments", 500, "investments-error");
  await step("investment-fund, not valid", fundPage, "investment-fund", 500, "investments-error");
  h.investments.documents = entries;

  // Investment forms (T215). The ids are invented, and not those that the forms got.
  const newFund = "/investments/new-fund";
  const enter = "/investments/funds/fund-a/enter/purchase";
  const revision = String(entries.length);
  const purchase = { movement_id: "a".repeat(32), revision, day: "2030-06-01", amount: "500" };
  const fundB = { fund_id: "b".repeat(32), revision, name: "Example fund B", group: "Bonds" };
  const [fundAdd, entryAdd] = ["investment-fund-add", "investment-entry-add"] as const;
  await step("new fund form", getRequest(newFund, s), "investment-fund-form", 200);
  await step("entry form", getRequest(enter, s), "investment-entry-form", 200);
  await step("new fund", postRequest(newFund, fundB, s), fundAdd, 303);
  await step("entry", postRequest(enter, purchase, s), entryAdd, 303);
  await step("entry, twice", postRequest(enter, purchase, s), entryAdd, 303);
  const changed = { ...purchase, amount: "600" };
  await step("entry, changed", postRequest(enter, changed, s), entryAdd, 409);
  const unread = { ...purchase, amount: "x" };
  await step("entry, no amount", postRequest(enter, unread, s), entryAdd, 422);
  await step("new fund without a session", postRequest(newFund, fundB), fundAdd, 401);
  h.investments.documents = entries;

  // Corrections (T217), of the value that fund A has on 01-31
  const edit = "/investments/funds/fund-a/values/2030-01-31";
  const withdraw = `${edit}/withdraw`;
  const [editForm, editPost] = ["investment-entry-edit-form", "investment-entry-edit"] as const;
  const withdrawForm = "investment-entry-withdraw-form";
  const withdrawPost = "investment-entry-withdraw";
  const corrected = { revision, fund: "fund-a", day: "2030-01-31", amount: "950" };
  await step("edit form", getRequest(edit, s), editForm, 200);
  await step("withdraw form", getRequest(withdraw, s), withdrawForm, 200);
  await step("PUT on edit", request("PUT", edit, s), editForm, 405);
  await step("PUT on withdraw", request("PUT", withdraw, s), withdrawForm, 405);
  await step("edit without a session", postRequest(edit, corrected), editPost, 401);
  await step("edit, no amount", postRequest(edit, { ...corrected, amount: "" }, s), editPost, 422);
  await step("edit", postRequest(edit, corrected, s), editPost, 303);
  await step("edit, twice", postRequest(edit, corrected, s), editPost, 303);
  await step("withdraw, changed", postRequest(withdraw, { revision }, s), withdrawPost, 409);
  const since = String(entries.length + 1);
  await step("withdraw", postRequest(withdraw, { revision: since }, s), withdrawPost, 303);
  await step("withdraw form, withdrawn", getRequest(withdraw, s), withdrawForm, 404);
  h.investments.documents = entries;

  // Writes
  const send = (
    name: string,
    rest: string,
    fields: Fields,
    route: LogEntry["route"],
    status: number,
  ) => step(name, postRequest(at(SCN, rest), fields, s), route, status);
  await step("create", create, "create", 303);
  await step("create, no name", postRequest("/scenarios", { name: "" }, s), "create", 422);
  await send("rename", "/rename", { name: "Renamed", revision: "1" }, "rename", 303);
  await send("rename, stale", "/rename", { name: "Again", revision: "1" }, "rename", 409);
  await send("rename, no name", "/rename", { name: "", revision: "2" }, "rename", 422);
  await send("duplicate", "/duplicate", { name: "Copy" }, "duplicate", 303);
  const cost = { kind: "add-fixed-cost", label: "third cost", monthly: "300" };
  await send("change-add", "/changes", { ...cost, revision: "2" }, "change-add", 303);
  await send(
    "change-add, bad field",
    "/changes",
    { ...cost, monthly: "", revision: "3" },
    "change-add",
    422,
  );
  await send(
    "change-move",
    "/changes/0/move",
    { direction: "down", revision: "3" },
    "change-move",
    303,
  );
  await send(
    "change-move, past the end",
    "/changes/0/move",
    { direction: "up", revision: "4" },
    "change-move",
    422,
  );
  await send("change-delete", "/changes/0/delete", { revision: "4" }, "change-delete", 303);
  await send(
    "change-delete, no such change",
    "/changes/9/delete",
    { revision: "5" },
    "change-delete",
    422,
  );
  await send("edits", "/edits", { savings: "6 000", revision: "5" }, "edits", 303);
  await send("edits, bad field", "/edits", { savings: "-1", revision: "6" }, "edits", 422);

  // Baseline and planner errors
  seed(h, { id: SCN_2, changes: [{ kind: "remove-debt", debtId: "debt-999" }] });
  await step("show, planner error", getRequest(at(SCN_2), s), "show", 200);
  const loaded = h.baseline.answer;
  baselineFails(h, "missing");
  const form = getRequest(at(SCN, "/changes/new?kind=add-loan"), s);
  const edits = postRequest(at(SCN, "/edits"), { savings: "1", revision: "6" }, s);
  const add = postRequest(at(SCN, "/changes"), { ...cost, revision: "6" }, s);
  await step("list, no baseline", getRequest("/", s), "list", 200, "baseline-error");
  await step("show, no baseline", getRequest(at(SCN), s), "show", 200, "baseline-error");
  await step("change-form, no baseline", form, "change-form", 200, "baseline-error");
  await step("edits, no baseline", edits, "edits", 422, "baseline-error");
  await step("change-add, no baseline", add, "change-add", 422, "baseline-error");
  h.baseline.answer = loaded;

  // Server errors
  h.repo.failures.get = { kind: "storage" };
  await step("storage error", getRequest(at(SCN), s), "show", 500, "storage-error");
  h.repo.failures.get = new Error("synthetic exception text");
  await step("exception", getRequest(at(SCN), s), "show", 500, "internal-error");
  delete h.repo.failures.get;
  h.investments.failure = { kind: "storage" };
  await step("investments, storage error", overview, "investments", 500, "storage-error");
  h.investments.failure = new RangeError("synthetic exception text");
  await step("investment-fund, exception", fundPage, "investment-fund", 500, "internal-error");
  h.investments.failure = null;

  // Ends of a scenario and of sessions
  await send("delete", "/delete", { revision: "6" }, "delete", 303);
  await step("logout", postRequest("/logout", {}, s), "logout", 303, "logout");
  const late = await signIn(h);
  h.clock.now += IDLE_MS + 1;
  await step("idle too long", getRequest("/", late), "list", 401, "session-expired");

  const tokens = h.announced.map((link) => new URL(link).searchParams.get("token") ?? "");
  secrets.push(...tokens, s.cookie, late.cookie);
  return { h, steps, secrets: secrets.map((x) => x.replace("planner_session=", "")) };
}
