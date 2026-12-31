// Shared helpers for the T069 tests (src/ingest/import-run.*.test.ts): the input of a run, a clock that the
// test sets, a route that answers from a script, a repository that logs its commits and can fail or stop, and
// the expected outcomes. Test code only; nothing here is the implementation. All data is synthetic
// (fixtures/ingest/run-setup.json and schedule-setup.json).
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type {
  AccountOutcome,
  BankRoute,
  FetchedTransaction,
  FetchState,
  ImportBank,
  ImportDeps,
  ImportOutcome,
  ImportRunInput,
  SkipReason,
} from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import { runImport } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ImportChanges, ImportRepository } from "../../src/store/index.js";
import { fakePages, fakeRoute, SAVED } from "./import-stored.js";
import { ACC, booked } from "./ingest.js";
import { type Json, readJson } from "./json.js";
import { okOf } from "./scenarios.js";
import { consentWith, EMPTY_STATE, SCHEDULE, WINDOW_RULES, winter } from "./schedule.js";

const SETUP = readJson("fixtures/ingest/run-setup.json") as unknown as {
  readonly rawRetentionDays: number;
  readonly rateLimitPauseMinutes: number;
  readonly books: Json;
};
/** "BOOKS 1" of X5, as the aggregator delivers it. */
export const BOOKS = SETUP.books;

export const ACC_2 = "acc-002";
export const DAY = "2026-03-10";
export const NEXT = "2026-03-11";

// ---- Input ----

/** A bank with linked accounts (`acc-001` unless given) and the shared consent. */
export const bankOf = (
  route: BankRoute,
  accounts: readonly (string | { readonly accountId: string; readonly linked: boolean })[] = [ACC],
  over: Partial<ImportBank> = {},
): ImportBank => ({
  bankId: "bank-1",
  consent: consentWith(),
  route,
  accounts: accounts.map((a) => (typeof a === "string" ? { accountId: a, linked: true } : a)),
  ...over,
});

export const inputOf = (
  banks: readonly ImportBank[],
  over: Partial<ImportRunInput> = {},
): ImportRunInput => ({
  banks,
  times: SCHEDULE.times,
  timezone: SCHEDULE.timezone,
  factMaxPerDay: SCHEDULE.maxPerDay,
  configMaxPerDay: null,
  window: WINDOW_RULES,
  rawRetentionDays: SETUP.rawRetentionDays,
  rateLimitPauseMinutes: SETUP.rateLimitPauseMinutes,
  ...over,
});

/** One run at a fixed instant that must give a list of outcomes. */
export async function runAt(
  imports: ImportRepository,
  now: Date,
  banks: readonly ImportBank[],
  over: { readonly input?: Partial<ImportRunInput>; readonly deps?: Partial<ImportDeps> } = {},
): Promise<readonly AccountOutcome[]> {
  const deps: ImportDeps = { imports, now: () => new Date(now), ...over.deps };
  return okOf(await runImport(deps, inputOf(banks, over.input)));
}

/** One run for `acc-001` alone. */
export async function runOne(
  imports: ImportRepository,
  now: Date,
  route: BankRoute,
  over: Parameters<typeof runAt>[3] = {},
): Promise<AccountOutcome> {
  const [outcome, ...rest] = await runAt(imports, now, [bankOf(route)], over);
  if (outcome === undefined || rest.length > 0) return expect.fail("expected one outcome");
  return outcome;
}

/** A clock that the test sets while a run is active; null makes `now` throw. */
export function clockAt(start: Date) {
  const clock = {
    at: start as Date | null,
    now: () => {
      if (clock.at === null) throw new Error("the clock does not answer");
      return new Date(clock.at);
    },
  };
  return clock;
}

// ---- Route ----

export type Window = { readonly from: IsoDate; readonly to: IsoDate };
export type Answer = Awaited<ReturnType<BankRoute["fetchAccount"]>>;
export type Part = "ok" | { readonly kind: "failed"; readonly code: string } | RouteFailure;
type RouteFailure =
  | { readonly kind: "rate-limited"; readonly retryAfterSeconds: number | null }
  | { readonly kind: "consent-expired" };

export const COFFEE = booked("2026-03-09", -4500, "COFFEE 1");
export const EXPIRED = { kind: "consent-expired" } as const;
export const limited = (retryAfterSeconds: number | null = null) =>
  ({ kind: "rate-limited", retryAfterSeconds }) as const;
export const failure = (code: string) => ({ kind: "failed", code }) as const;

/** An answer for `window`: "COFFEE 1" and the balance 120000 unless given; a part that is not "ok" fails. */
export function answer(
  window: Window,
  o: {
    readonly items?: readonly FetchedTransaction[];
    readonly balance?: number;
    readonly transactions?: Part;
    readonly balances?: Part;
    /** The reasons of the route why the answer is not complete (T182). */
    readonly incomplete?: readonly string[];
  } = {},
): Answer {
  const { transactions = "ok", balances = "ok" } = o;
  const reasons = o.incomplete === undefined ? {} : { incomplete: o.incomplete };
  return {
    transactions:
      transactions === "ok"
        ? { ok: true, value: fakePages(o.items ?? [COFFEE], window, reasons) }
        : { ok: false, error: transactions },
    balances:
      balances === "ok"
        ? { ok: true, value: String(o.balance ?? 120000) }
        : { ok: false, error: balances },
  };
}

type Reply = (accountId: string, window: Window, call: number) => Answer | Promise<Answer>;

/**
 * A fake route. `reply` answers each request (its number counts from 1); without it every request gets
 * `answer(window)`. `requests` holds the account and window of each request, `parsed` each parser call.
 */
export function routeOf(
  reply: Reply = (_, window) => answer(window),
  over: Partial<BankRoute> = {},
) {
  const requests: { readonly accountId: string; readonly window: Window }[] = [];
  const { route, calls } = fakeRoute({
    // Not async: a reply that throws makes `fetchAccount` throw.
    fetchAccount: (accountId, window) => {
      requests.push({ accountId, window });
      return Promise.resolve(reply(accountId, window, requests.length));
    },
    ...over,
  });
  return {
    route,
    requests,
    accounts: () => requests.map((r) => r.accountId),
    parsed: () => calls.filter(([method]) => method !== "fetchAccount"),
  };
}

/** A promise that never settles: the request, or the process, that never comes back. */
export const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

/** A promise with its `resolve`. */
export function signal<T = void>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

// ---- Repository ----

type CommitResult = ReturnType<ImportRepository["commit"]>;
export type CommitHook = (
  n: number,
  real: () => CommitResult,
  changes: ImportChanges,
) => CommitResult;

/** `imports` with `onCommit` in place of `commit`; `n` counts the account's commits from 1. */
export function withCommits(imports: ImportRepository, accountId: string, onCommit: CommitHook) {
  const seen: ImportChanges[] = [];
  const hooked: ImportRepository = {
    ...imports,
    commit: (id, revision, changes) => {
      const real = () => imports.commit(id, revision, changes);
      if (id !== accountId) return real();
      seen.push(changes);
      return onCommit(seen.length, real, changes);
    },
  };
  return { imports: hooked, seen };
}

export const storeError = (kind: "storage" | "revision-conflict" | "already-exists") =>
  Promise.resolve({ ok: false, error: { kind } } as const);

/** Another run's commit: the newest state with `over`, so that a revision read before it is old. */
export async function commitElsewhere(
  imports: ImportRepository,
  over: Partial<FetchState> = {},
  accountId = ACC,
): Promise<void> {
  const { revision, state } = okOf(await imports.state(accountId));
  const next = { ...((state as FetchState | null) ?? EMPTY_STATE), ...over };
  okOf(await imports.commit(accountId, revision, { state: next }));
}

/**
 * A run whose process ends right after commit number `last` of `acc-001`: that commit is done, but the run
 * never hears of it. Resolves when the process has ended.
 */
export async function crashAfterCommit(
  imports: ImportRepository,
  last: number,
  now: Date,
  banks: readonly ImportBank[],
): Promise<void> {
  const ended = signal();
  const hooked = withCommits(imports, ACC, async (n, real) => {
    const result = await real();
    if (n < last) return result;
    okOf(result);
    ended.resolve();
    return never();
  });
  const run = runImport({ imports: hooked.imports, now: () => new Date(now) }, inputOf(banks));
  await Promise.race([ended.promise, run.then(() => expect.fail("the run did not crash"))]);
}

/** Commits of a successful fetch of an account without old or leftover responses: attempt, then response. */
export const ATTEMPT = 1;
export const RESPONSE = 2;

// ---- What the store holds ----

/** Everything the store holds for one account but the raw responses. */
export async function holds(imports: ImportRepository, accountId = ACC) {
  const { state } = okOf(await imports.state(accountId));
  return {
    state: state as FetchState,
    records: okOf(await imports.records(accountId)).records.map((r) => r.document),
    events: okOf(await imports.events(accountId, 0)).map((e) => e.document),
    balances: okOf(await imports.balances(accountId)),
  };
}

export const stateOf = async (imports: ImportRepository, accountId = ACC): Promise<FetchState> =>
  (await holds(imports, accountId)).state;

/** The first run of X1's data for `accounts`: 03-10 06:05, one record and balance 120000 each. */
export async function firstRun(
  imports: ImportRepository,
  accounts: readonly string[] = [ACC],
): Promise<void> {
  const outcomes = await runAt(imports, winter(DAY, "06:05"), [bankOf(routeOf().route, accounts)]);
  expect(outcomes.map((o) => o.fetch)).toStrictEqual(accounts.map(() => FETCHED));
}

// ---- Expected outcomes ----

export const attempted = (transactions: string, balances: string) =>
  ({ kind: "attempted", transactions, balances }) as const;
export const FETCHED = attempted("ok", "ok");
export const errorOf = (code: "storage" | "stored-invalid" | "conflict") =>
  ({ kind: "error", code }) as const;

export const outcomeOf = (
  fetch: AccountOutcome["fetch"],
  o: {
    readonly retried?: ImportOutcome;
    readonly imported?: ImportOutcome;
    readonly accountId?: string;
  } = {},
): AccountOutcome => ({
  accountId: o.accountId ?? ACC,
  retried: o.retried ?? null,
  fetch,
  imported: o.imported ?? null,
});

export const skipped = (reason: SkipReason, o: Parameters<typeof outcomeOf>[1] = {}) =>
  outcomeOf({ kind: "skipped", reason }, o);

/** Both parts imported, with these counts. */
export const both = (inserted: number, updated = 0, events = 0): ImportOutcome => ({
  transactions: { kind: "imported", inserted, updated, events, leftOut: 0 },
  balance: SAVED,
});
