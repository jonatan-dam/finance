// One import run over all banks and accounts (SPEC.md § Order of a run, T069). Internal file of the exported
// `runImport`. The order of the commits is the safety rule: the attempt is saved before the request, and the
// raw response before any parser. Outcomes and messages hold ids, counts and kinds, never text of an error.
import type { IsoDate, MoneyResult } from "../core/index.js";
import type { ImportChanges, ImportRepository } from "../store/index.js";
import { dayNumber } from "./dates.js";
import { importStored, stored } from "./import-stored.js";
import {
  type Answered,
  EMPTY_STATE,
  isLate,
  pauseEnd,
  withAnswer,
  withAttempt,
  withoutOldRaws,
} from "./run-state.js";
import {
  decideFetch,
  FIRST_DAY_NUMBER,
  fetchWindow,
  localMinute,
  requireInteger,
} from "./schedule.js";
import { isObject, isString } from "./shape.js";
import { isFetchState } from "./stored-checks.js";
import type {
  AccountOutcome,
  BankRoute,
  FetchDecision,
  FetchOutcome,
  FetchState,
  ImportBank,
  ImportDeps,
  ImportOutcome,
  ImportRunError,
  ImportRunInput,
  LocalMinute,
  RouteError,
  ScheduleRules,
  SkipReason,
} from "./types.js";

/** Tries in all when another run commits in the meantime: a technical bound of the SPEC, not a fact. */
const MAX_TRIES = 3;

type ErrorCode = Extract<FetchOutcome, { readonly kind: "error" }>["code"];
type Loaded = { readonly revision: number; readonly state: FetchState };
type LoadResult = MoneyResult<Loaded, ErrorCode>;
type Answer = Awaited<ReturnType<BankRoute["fetchAccount"]>>;

/** What stays the same for the whole run. */
type Run = {
  readonly imports: ImportRepository;
  readonly clock: () => Date;
  readonly rules: ScheduleRules;
  readonly input: ImportRunInput;
};
/** A bank during the run; `expired` turns true when no more requests may go to it. */
type RunBank = { readonly bank: ImportBank; expired: boolean };
type Account = ImportBank["accounts"][number];

const NOT_IMPORTED: ImportOutcome = { transactions: { kind: "none" }, balance: { kind: "none" } };

const skipped = (reason: SkipReason): FetchOutcome => ({ kind: "skipped", reason });
const errorOf = (code: ErrorCode): FetchOutcome => ({ kind: "error", code });

// ---- Clock ----

/** Reads the clock. One that throws gives an invalid Date, so both failures take the same path. */
function readClock(now: () => Date): Date {
  try {
    return now();
  } catch {
    return new Date(NaN);
  }
}

/** `now` in the time zone of the run, or null when `decideFetch` would refuse it. */
function minuteOrNull(now: Date, timezone: string): LocalMinute | null {
  try {
    return localMinute(now, timezone);
  } catch {
    return null;
  }
}

// ---- Arguments ----

function requireUnique(ids: readonly string[], message: string): void {
  if (new Set(ids).size !== ids.length) throw new RangeError(message);
}

/** Throws `RangeError` for a wiring error; the message names the argument only. */
function checkWiring(input: ImportRunInput, rules: ScheduleRules, now: Date): void {
  requireInteger(input.factMaxPerDay, 1, "factMaxPerDay");
  if (input.configMaxPerDay !== null) requireInteger(input.configMaxPerDay, 1, "configMaxPerDay");
  requireInteger(input.rawRetentionDays, 1, "rawRetentionDays");
  requireInteger(input.rateLimitPauseMinutes, 1, "rateLimitPauseMinutes");
  // Checks `now`, the time zone and the times.
  decideFetch(null, null, rules, now);
  const { day: today } = localMinute(now, rules.timezone);
  // Between them, these two calls check both fields of the window, and how far back each one goes.
  fetchWindow(today, today, input.window);
  fetchWindow(null, today, input.window);
  if (dayNumber(today) - input.rawRetentionDays < FIRST_DAY_NUMBER)
    throw new RangeError("rawRetentionDays goes back before the first supported year");
  requireUnique(
    input.banks.map((bank) => bank.bankId),
    "banks must each have their own bankId",
  );
  requireUnique(
    input.banks.flatMap((bank) => bank.accounts.map((account) => account.accountId)),
    "accounts must each have their own accountId",
  );
}

/** The errors of the config that are values, in the order of the SPEC. */
function limitError(
  input: ImportRunInput,
  { times, maxPerDay }: ScheduleRules,
): ImportRunError | null {
  if (maxPerDay > input.factMaxPerDay) return { kind: "limit-above-fact" };
  if (times.length > maxPerDay)
    return { kind: "too-many-sync-times", times: times.length, maxPerDay };
  return null;
}

// ---- Store ----

/** Step 1: the checked state of an account. */
async function load(imports: ImportRepository, accountId: string): Promise<LoadResult> {
  const read = await stored(() => imports.state(accountId));
  if (!read.ok) return { ok: false, error: "storage" };
  const { revision, state } = read.value;
  if (revision === 0) return { ok: true, value: { revision, state: EMPTY_STATE } };
  if (!isFetchState(state)) return { ok: false, error: "stored-invalid" };
  return { ok: true, value: { revision, state } };
}

/**
 * Commits what `changesOf` makes of the newest state, again after each conflict, and gives the state that is
 * then stored. Without changes there is no commit. The first try uses `loaded` when it is given.
 */
async function commitOnNewest(
  imports: ImportRepository,
  accountId: string,
  loaded: Loaded | null,
  changesOf: (state: FetchState) => (ImportChanges & { readonly state: FetchState }) | null,
): Promise<LoadResult> {
  for (let tries = 1; ; tries += 1) {
    const base: LoadResult =
      tries === 1 && loaded !== null ? { ok: true, value: loaded } : await load(imports, accountId);
    if (!base.ok) return base;
    const { revision, state } = base.value;
    const changes = changesOf(state);
    if (changes === null) return base;
    const saved = await stored(() => imports.commit(accountId, revision, changes));
    if (saved.ok) return { ok: true, value: { revision: saved.value, state: changes.state } };
    if (saved.error.kind !== "revision-conflict") return { ok: false, error: "storage" };
    if (tries === MAX_TRIES) return { ok: false, error: "conflict" };
  }
}

/** Whether the bank has already said, for any of its accounts, that the current consent has expired. */
async function hasExpiredConsent(imports: ImportRepository, bank: ImportBank): Promise<boolean> {
  if (bank.consent === null) return false;
  for (const { accountId } of bank.accounts) {
    // A state that cannot be used does not count here; its own account gets the error.
    const read = await load(imports, accountId);
    if (read.ok && read.value.state.expiredConsent === bank.consent.id) return true;
  }
  return false;
}

// ---- Request ----

const UNEXPECTED: { readonly ok: false; readonly error: RouteError } = {
  ok: false,
  error: { kind: "failed", code: "unexpected" },
};

function isRouteError(error: unknown): boolean {
  if (!isObject(error) || !("kind" in error)) return false;
  if (error.kind === "failed") return "code" in error && isString(error.code);
  return error.kind === "rate-limited" || error.kind === "consent-expired";
}

/** The outer shape of one part of an answer. What is inside is checked when it is imported. */
function isResult(result: unknown, isValue: (value: unknown) => boolean): boolean {
  if (!isObject(result) || !("ok" in result)) return false;
  if (result.ok === true) return "value" in result && isValue(result.value);
  return result.ok === false && "error" in result && isRouteError(result.error);
}

/** The one request of an attempt. A route that breaks its contract gives `unexpected` for both parts. */
async function request(
  route: BankRoute,
  accountId: string,
  window: ReturnType<typeof fetchWindow>,
): Promise<Answer> {
  try {
    const { transactions, balances } = await route.fetchAccount(accountId, window);
    if (isResult(transactions, isObject) && isResult(balances, isString))
      return { transactions, balances };
  } catch {
    // What was thrown is not looked at: it can hold text of the bank.
  }
  return { transactions: UNEXPECTED, balances: UNEXPECTED };
}

function partText(part: MoneyResult<unknown, RouteError>): string {
  if (part.ok) return "ok";
  return part.error.kind === "failed" ? part.error.code : part.error.kind;
}

// ---- One account ----

type Fetched = Pick<AccountOutcome, "fetch" | "imported">;
const notImported = (fetch: FetchOutcome): Fetched => ({ fetch, imported: null });

/** Step 4, without the window. `decideFetch` knows neither the bank's other accounts nor the links. */
function decide(
  { rules }: Run,
  { bank, expired }: RunBank,
  { linked }: Account,
  state: FetchState,
  now: Date,
): FetchDecision {
  const decision = decideFetch(state, bank.consent, rules, now);
  if (
    decision.kind === "skip" &&
    (decision.reason === "no-consent" || decision.reason === "consent-expired")
  )
    return decision;
  if (expired) return { kind: "skip", reason: "consent-expired" };
  if (!linked) return { kind: "skip", reason: "not-linked" };
  return decision;
}

/** The window of the fetch, or null when the stored `importedTo` gives none. */
function windowOrNull(
  { input }: Run,
  state: FetchState,
  today: IsoDate,
): ReturnType<typeof fetchWindow> | null {
  try {
    return fetchWindow(state.importedTo, today, input.window);
  } catch {
    return null;
  }
}

/** Steps 4 to 7: at most one request, and only after its attempt is saved. */
async function fetchIfDue(
  run: Run,
  runBank: RunBank,
  account: Account,
  { revision, state }: Loaded,
  now: Date,
): Promise<Fetched> {
  const { imports, input } = run;
  const { route, consent } = runBank.bank;
  const { accountId } = account;

  const decision = decide(run, runBank, account, state, now);
  if (decision.kind === "skip") return notImported(skipped(decision.reason));
  const { at } = decision;
  const window = windowOrNull(run, state, at.day);
  if (window === null) return notImported(errorOf("stored-invalid"));

  // Step 5. One try only: a conflict means that another run is active.
  const attempt = withAttempt(state, at);
  const saved = await stored(() => imports.commit(accountId, revision, { state: attempt }));
  if (!saved.ok)
    return notImported(
      saved.error.kind === "revision-conflict" ? skipped("busy") : errorOf("storage"),
    );

  // Step 6. A clock that fails now does not lose the response: the start of the account is used instead.
  const { transactions, balances } = await request(route, accountId, window);
  const later = readClock(run.clock);
  const laterMinute = minuteOrNull(later, input.timezone);
  const answeredAt = laterMinute === null ? now : later;

  const errors = [transactions, balances].flatMap((part) => (part.ok ? [] : [part.error]));
  const expired = errors.some((error) => error.kind === "consent-expired");
  // Before the commit, so that it also holds when the commit fails.
  if (expired) runBank.expired = true;

  const fetch: FetchOutcome = {
    kind: "attempted",
    transactions: partText(transactions),
    balances: partText(balances),
  };
  const answered: Answered = {
    number: attempt.attempts,
    day: at.day,
    transactions: transactions.ok,
    balances: balances.ok,
    pausedUntil: pauseEnd(errors, input.rateLimitPauseMinutes, answeredAt),
    expiredConsent: expired && consent !== null ? consent.id : null,
  };
  const hasRaw = answered.transactions || answered.balances;
  if (!hasRaw && answered.pausedUntil === null && !expired) return notImported(fetch);

  const document = {
    day: at.day,
    transactions: transactions.ok ? transactions.value : null,
    balances: balances.ok ? balances.value : null,
  };
  const kept = await commitOnNewest(imports, accountId, null, (newest) => {
    const next = withAnswer(newest, answered);
    if (next === null) return null;
    return hasRaw
      ? { state: next, putRaw: { number: answered.number, document } }
      : { state: next };
  });
  if (!kept.ok) return notImported(errorOf(kept.error));

  // Step 7.
  if (!hasRaw) return notImported(fetch);
  if (isLate(kept.value.state, answered.number)) return { fetch, imported: NOT_IMPORTED };
  const today = laterMinute?.day ?? at.day;
  return { fetch, imported: await importStored(imports, route, accountId, today) };
}

/** Steps 1 to 7 for one account. */
async function runAccount(
  run: Run,
  runBank: RunBank,
  account: Account,
): Promise<Omit<AccountOutcome, "accountId">> {
  const { imports, input } = run;
  const { accountId } = account;
  const now = readClock(run.clock);
  const today = minuteOrNull(now, input.timezone)?.day;
  if (today === undefined) return { retried: null, ...notImported(skipped("clock")) };

  let loaded = await load(imports, accountId);
  if (!loaded.ok) return { retried: null, ...notImported(errorOf(loaded.error)) };

  // Step 2, before step 3: a response that a pointer names is not deleted without a last try.
  let retried: ImportOutcome | null = null;
  const { pendingTransactions, pendingBalance } = loaded.value.state;
  if (pendingTransactions !== null || pendingBalance !== null) {
    retried = await importStored(imports, runBank.bank.route, accountId, today);
    loaded = await load(imports, accountId);
    if (!loaded.ok) return { retried, ...notImported(errorOf(loaded.error)) };
  }

  const cleaned = await commitOnNewest(imports, accountId, loaded.value, (state) => {
    const without = withoutOldRaws(state, today, input.rawRetentionDays);
    return without === null ? null : { state: without.state, deleteRaws: without.deleted };
  });
  if (!cleaned.ok) return { retried, ...notImported(errorOf(cleaned.error)) };

  return { retried, ...(await fetchIfDue(run, runBank, account, cleaned.value, now)) };
}

// ---- All accounts ----

/** `stopped()` as the run asks it: once it is true or throws, it is not asked again. */
function stopSignal(stopped: ImportDeps["stopped"]): () => boolean {
  let isStopped = false;
  return () => {
    if (isStopped) return true;
    try {
      isStopped = stopped?.() ?? false;
    } catch {
      isStopped = true;
    }
    return isStopped;
  };
}

/** Runs one import over all banks and accounts, in the order given (SPEC § Order of a run). */
export async function runImport(
  deps: ImportDeps,
  input: ImportRunInput,
): Promise<MoneyResult<readonly AccountOutcome[], ImportRunError>> {
  const rules: ScheduleRules = {
    times: input.times,
    timezone: input.timezone,
    maxPerDay: input.configMaxPerDay ?? input.factMaxPerDay,
  };
  const clock = (): Date => deps.now();
  checkWiring(input, rules, readClock(clock));
  const error = limitError(input, rules);
  if (error !== null) return { ok: false, error };

  const run: Run = { imports: deps.imports, clock, rules, input };
  const isStopped = stopSignal(deps.stopped);
  const outcomes: AccountOutcome[] = [];
  for (const bank of input.banks) {
    let runBank: RunBank | null = null;
    for (const account of bank.accounts) {
      const { accountId } = account;
      let outcome: AccountOutcome;
      if (isStopped()) {
        outcome = { accountId, retried: null, ...notImported(skipped("stopped")) };
      } else {
        // At the bank's first account, and not earlier: a stopped run reads nothing.
        runBank ??= { bank, expired: await hasExpiredConsent(deps.imports, bank) };
        outcome = { accountId, ...(await runAccount(run, runBank, account)) };
      }
      outcomes.push(outcome);
      try {
        deps.report?.(outcome);
      } catch {
        // A report that fails must not stop the run.
      }
    }
  }
  return { ok: true, value: outcomes };
}
