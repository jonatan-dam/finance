// Shared helpers for the T068 tests: src/ingest/route.test.ts and src/ingest/import-stored.*.test.ts.
// The setup of examples A1 to A5 and I1 to I9 (fixtures/ingest/import-examples.json), builders for stored
// states and raw responses, a real store filled by commits, a repository that records its calls, and a fake
// route whose pages hold ready-made transactions. Test code only; nothing here is the implementation.
// All data is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of the adapter
import type { AccountLink } from "../../src/adapters/enable-banking/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { BankProfile, IngestConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { AccountBalance, IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type {
  BankRoute,
  FetchBatch,
  FetchedTransaction,
  FetchState,
  IngestRecord,
  RawTransactionPages,
} from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import { createEnableBankingRoute } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- ImportOutcome is not exported before the run (SPEC § Schedule)
import type { ImportOutcome } from "../../src/ingest/types.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ImportDocument, ImportRepository } from "../../src/store/index.js";
import { ACC, m, RULES } from "./ingest.js";
import { type Json, readJson } from "./json.js";
import { freshStore, okOf } from "./scenarios.js";
import { EMPTY_STATE } from "./schedule.js";

// ---- importStored, from its own file (F36: it is not exported from index.ts) ----

type ImportStored = (
  imports: ImportRepository,
  route: BankRoute,
  accountId: string,
  today: IsoDate,
) => Promise<ImportOutcome>;

/**
 * `importStored` of src/ingest/import-stored.ts. The file is loaded at the first call, so that the test
 * files load, and each test fails on its own, before the file exists.
 */
export async function importStored(...args: Parameters<ImportStored>): Promise<ImportOutcome> {
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment -- the tests are written before the file exists
  // @ts-ignore
  const loaded: unknown = await import("../../src/ingest/import-stored.js");
  return (loaded as { readonly importStored: ImportStored }).importStored(...args);
}

// ---- Setup of the SPEC examples ----

type Setup = {
  readonly profile: BankProfile;
  readonly ingest: IngestConfig;
  readonly links: readonly AccountLink[];
  readonly window: { readonly from: IsoDate; readonly to: IsoDate };
  readonly items: Readonly<
    Record<"coffee" | "coffeeInEuro" | "shopPending" | "shopBooked" | "informational", Json>
  >;
};

const SETUP = readJson("fixtures/ingest/import-examples.json") as unknown as Setup;
export const PROFILE = SETUP.profile;
export const INGEST = SETUP.ingest;
/** `acc-001` to `uid-1` and `acc-002` to `uid-2`. */
export const LINKS = SETUP.links;
/** `W` of the examples: 2026-02-28 to 2026-03-10. */
export const W = SETUP.window;
/** Transactions as the aggregator delivers them. */
export const ITEMS = SETUP.items;

/** One page of transactions as the aggregator delivers it. */
export const ebPage = (...items: readonly Json[]): string =>
  JSON.stringify({ transactions: items });

/** A balances body as the aggregator delivers it; `amount` is a decimal string in kroner. */
export const ebBalances = (amount: string): string =>
  JSON.stringify({
    balances: [{ balance_type: "ITAV", balance_amount: { currency: "NOK", amount } }],
  });

/** The aggregator route of the examples, over an adapter that must not be called. */
export const aggregatorRoute = (): BankRoute =>
  createEnableBankingRoute({
    adapter: { fetchAccounts: () => Promise.reject(new Error("importStored sent a request")) },
    profile: PROFILE,
    ingest: INGEST,
    links: LINKS,
  });

// ---- States and raw responses ----

/** A raw response as the store holds it (SPEC § Order of a run, step 6). */
export type RawResponse = {
  readonly day: IsoDate;
  readonly transactions: RawTransactionPages | null;
  readonly balances: string | null;
};

/** Shared state of I1: one attempt, last 03-10 06:05 (1), raw response 1 of that day, both pointers 1. */
export const SHARED_STATE: FetchState = {
  ...EMPTY_STATE,
  attempts: 1,
  lastAttempt: { at: { day: "2026-03-10", time: "06:05" }, countThatDay: 1 },
  raws: [{ number: 1, day: "2026-03-10" }],
  pendingTransactions: 1,
  pendingBalance: 1,
};

export const stateWith = (over: Partial<FetchState>): FetchState => ({ ...SHARED_STATE, ...over });

/** The state after the response `number` of `day` is stored, as step 6 of a run writes it. */
export function afterResponse(
  state: FetchState,
  number: number,
  response: RawResponse,
): FetchState {
  const { day } = response;
  const last = state.lastAttempt;
  const countThatDay = last !== null && last.at.day === day ? last.countThatDay + 1 : 1;
  return {
    ...state,
    attempts: number,
    lastAttempt: { at: { day, time: "16:05" }, countThatDay },
    raws: [...state.raws, { number, day }],
    pendingTransactions: response.transactions === null ? state.pendingTransactions : number,
    pendingBalance: response.balances === null ? state.pendingBalance : number,
  };
}

// ---- A real store ----

export const docOf = (record: IngestRecord): ImportDocument => ({
  id: record.id,
  document: record,
});

/** What a test puts in the store; documents are `unknown`, so that they can be invalid. */
export type Stored = {
  readonly state: unknown;
  readonly raws?: Readonly<Record<number, unknown>>;
  readonly records?: readonly ImportDocument[];
};

/** A real store in a temporary directory that holds `stored` for `acc-001`. */
export async function storeWith(stored: Stored) {
  const { path, store } = await freshStore();
  const { imports } = store;
  let revision = 0;
  for (const [number, document] of Object.entries(stored.raws ?? {}))
    revision = okOf(
      await imports.commit(ACC, revision, {
        state: stored.state,
        putRaw: { number: Number(number), document },
      }),
    );
  revision = okOf(
    await imports.commit(ACC, revision, {
      state: stored.state,
      insertRecords: stored.records ?? [],
    }),
  );
  return { path, store, imports, revision };
}

/** Stores the next raw response and its state in one commit, as step 6 of a run does. */
export async function storeResponse(
  imports: ImportRepository,
  number: number,
  response: RawResponse,
): Promise<void> {
  const { revision, state } = okOf(await imports.state(ACC));
  okOf(
    await imports.commit(ACC, revision, {
      state: afterResponse(state as FetchState, number, response),
      putRaw: { number, document: response },
    }),
  );
}

/** Everything the store holds for `acc-001` but the raw responses. */
export async function contents(imports: ImportRepository) {
  const { revision, state } = okOf(await imports.state(ACC));
  return {
    revision,
    state: state as FetchState,
    records: okOf(await imports.records(ACC)).records.map((r) => r.document as IngestRecord),
    events: okOf(await imports.events(ACC, 0)).map((e) => e.document),
    balances: okOf(await imports.balances(ACC)),
  };
}

// ---- A repository that records its calls ----

type Method = keyof ImportRepository;

/** `imports`, with every call counted and some methods replaced. */
export function watch(imports: ImportRepository, over: Partial<ImportRepository> = {}) {
  const calls: Method[] = [];
  const note = (method: Method): ImportRepository => {
    calls.push(method);
    return over[method] === undefined ? imports : { ...imports, ...over };
  };
  const watched: ImportRepository = {
    state: (...args) => note("state").state(...args),
    records: (...args) => note("records").records(...args),
    raw: (...args) => note("raw").raw(...args),
    events: (...args) => note("events").events(...args),
    balances: (...args) => note("balances").balances(...args),
    commit: (...args) => note("commit").commit(...args),
  };
  return { imports: watched, commits: () => calls.filter((c) => c === "commit").length };
}

// ---- A fake route with ready-made transactions ----

type FakePage = {
  readonly items: readonly FetchedTransaction[];
  readonly pendingComplete: boolean;
  readonly leftOut: number;
  /** Why the answer is not complete (T182); the fake route gives the key only when the page has it. */
  readonly incomplete?: readonly string[];
};

/** The transactions part of a raw response whose only page holds `items` for the fake route. */
export function fakePages(
  items: readonly FetchedTransaction[],
  window: RawTransactionPages["window"],
  o: Partial<Omit<FakePage, "items">> = {},
): RawTransactionPages {
  const page: FakePage = {
    items,
    pendingComplete: o.pendingComplete ?? true,
    leftOut: o.leftOut ?? 0,
    ...(o.incomplete === undefined ? {} : { incomplete: o.incomplete }),
  };
  return { window, pages: [JSON.stringify(page)] };
}

/** The batch that the fake route parses from `fakePages`. */
export function fakeBatch(accountId: string, raw: RawTransactionPages, rawRef: string): FetchBatch {
  const page = JSON.parse(raw.pages[0] ?? "") as FakePage;
  return {
    accountId,
    window: raw.window,
    pendingComplete: page.pendingComplete,
    transactions: page.items.map((item) => ({ ...item, accountId, rawRef })),
  };
}

/** The balance that the fake route parses from a text with a whole number of øre. */
export const fakeBalance = (accountId: string, raw: string, rawRef: string): AccountBalance => ({
  accountId,
  amount: m(Number(raw)),
  balanceType: "ITAV",
  referenceDate: null,
  rawRef,
});

/** A route over `fakePages` and `fakeBalance`; `calls` holds the arguments of every method called. */
export function fakeRoute(over: Partial<BankRoute> = {}) {
  const calls: unknown[][] = [];
  const base: BankRoute = {
    rules: RULES,
    fetchAccount: () => Promise.reject(new Error("importStored sent a request")),
    parseTransactions: (accountId, raw, rawRef) => {
      const { leftOut, incomplete } = JSON.parse(raw.pages[0] ?? "") as FakePage;
      const batch = fakeBatch(accountId, raw, rawRef);
      return {
        ok: true,
        value: { batch, leftOut, ...(incomplete === undefined ? {} : { incomplete }) },
      };
    },
    parseBalance: (accountId, raw, rawRef) => ({
      ok: true,
      value: fakeBalance(accountId, raw, rawRef),
    }),
    ...over,
  };
  const route: BankRoute = {
    rules: base.rules,
    fetchAccount: (...args) => {
      calls.push(["fetchAccount", ...args]);
      return base.fetchAccount(...args);
    },
    parseTransactions: (...args) => {
      calls.push(["parseTransactions", ...args]);
      return base.parseTransactions(...args);
    },
    parseBalance: (...args) => {
      calls.push(["parseBalance", ...args]);
      return base.parseBalance(...args);
    },
  };
  return { route, calls };
}

// ---- Expected outcomes ----

export const NONE = { kind: "none" } as const;
export const SAVED = { kind: "saved" } as const;
export const failed = (code: string) => ({ kind: "failed", code }) as const;
export const imported = (inserted: number, updated: number, events: number, leftOut = 0) =>
  ({ kind: "imported", inserted, updated, events, leftOut }) as const;
/** The outcome of an answer that is not complete, with the reasons of the route (T182). */
export const partly = (
  incomplete: readonly string[],
  inserted: number,
  updated = 0,
  events = 0,
  leftOut = 0,
) => ({ ...imported(inserted, updated, events, leftOut), incomplete }) as const;
/** The outcome when both parts failed with `code`. */
export const bothFailed = (code: string) => ({ transactions: failed(code), balance: failed(code) });
