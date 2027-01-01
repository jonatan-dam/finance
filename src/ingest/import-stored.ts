// Import of the raw responses that an account's stored state points to (SPEC.md § Import of a stored response,
// T068). Internal: only this module and its tests import it. Sends no request and never rejects. The code of a
// failure is a kind name, never text of a bank or of an error.
import type { AccountBalance, IsoDate, MoneyResult } from "../core/index.js";
import type { ImportChanges, ImportRepository, RepositoryError } from "../store/index.js";
import { planImport } from "./plan.js";
import { isFetchState, isRawResponse, type RawResponse } from "./stored-checks.js";
import { checkedRecords } from "./stored-records.js";
import type { BankRoute, FetchState, ImportOutcome, ImportPlan } from "./types.js";

/** Tries in all when another run commits in the meantime: a technical bound of the SPEC, not a fact. */
const MAX_TRIES = 3;

type Job = {
  readonly imports: ImportRepository;
  readonly route: BankRoute;
  readonly accountId: string;
  readonly today: IsoDate;
};

/** The number of the raw response that each part comes from; null when there is nothing to do for the part. */
type Pointers = { readonly transactions: number | null; readonly balance: number | null };

type None = { readonly kind: "none" };
type Failed = { readonly kind: "failed"; readonly code: string };
type Conflict = { readonly kind: "conflict" };
type Ready<T> = { readonly kind: "ready"; readonly value: T };

/** A checked raw response and the reference that its records and balance get. */
type StoredRaw = { readonly raw: RawResponse; readonly rawRef: string };
type ReadyTransactions = {
  readonly plan: ImportPlan;
  readonly leftOut: number;
  /** Why the answer is not complete, as the route says it; empty for a complete one (SPEC § Incomplete answer). */
  readonly incomplete: readonly string[];
  /** The end of the stored window. */
  readonly to: IsoDate;
};
type ReadyBalance = { readonly day: IsoDate; readonly document: AccountBalance };

const NONE: None = { kind: "none" };
const CONFLICT: Conflict = { kind: "conflict" };
const ready = <T>(value: T): Ready<T> => ({ kind: "ready", value });
const failed = (code: string): Failed => ({ kind: "failed", code });
const bothFailed = (code: string): ImportOutcome => ({
  transactions: failed(code),
  balance: failed(code),
});

/** A store call; one that throws or rejects counts as the error `storage`. */
export async function stored<T>(
  call: () => Promise<MoneyResult<T, RepositoryError>>,
): Promise<MoneyResult<T, RepositoryError>> {
  try {
    return await call();
  } catch {
    return { ok: false, error: { kind: "storage" } };
  }
}

/** Runs a parser or the plan; what it throws is not looked at. */
function guarded<T>(run: () => Ready<T> | Failed): Ready<T> | Failed {
  try {
    return run();
  } catch {
    return failed("unexpected");
  }
}

// ---- Reading ----

/** Reads and checks one raw response of the state's list. */
async function readRaw(
  { imports, accountId }: Job,
  state: FetchState,
  number: number | null,
): Promise<Ready<StoredRaw> | None | Failed> {
  if (number === null) return NONE;
  const read = await stored(() => imports.raw(accountId, number));
  if (!read.ok) return failed(read.error.kind === "not-found" ? "raw-missing" : "storage");
  const day = state.raws.find((entry) => entry.number === number)?.day;
  if (!isRawResponse(read.value, day)) return failed("stored-invalid");
  return ready({ raw: read.value, rawRef: `raw:${accountId}:${String(number)}` });
}

// ---- The two parts ----

async function prepareTransactions(
  { imports, route, accountId, today }: Job,
  revision: number,
  { raw, rawRef }: StoredRaw,
): Promise<Ready<ReadyTransactions> | Failed | Conflict> {
  const pages = raw.transactions;
  if (pages === null) return failed("stored-invalid");

  const parsed = guarded(() => {
    const result = route.parseTransactions(accountId, pages, rawRef);
    if (!result.ok) return failed(result.error);
    const { batch, leftOut, incomplete = [] } = result.value;
    if (batch.accountId !== accountId) return failed("account-mismatch");
    // Reasons that are no list must not count as a complete answer (SPEC § Incomplete answer).
    if (!Array.isArray(incomplete)) return failed("unexpected");
    return ready({ batch, leftOut, incomplete });
  });
  if (parsed.kind === "failed") return parsed;
  const { batch, leftOut, incomplete } = parsed.value;

  const read = await stored(() => imports.records(accountId));
  if (!read.ok) return failed("storage");
  // Compared before the records are checked, so that a failure is about data that belong together.
  if (read.value.revision !== revision) return CONFLICT;
  const records = checkedRecords(read.value.records, accountId);
  if (records === null) return failed("stored-invalid");

  return guarded(() => {
    // An item that an incomplete answer lacks has not vanished (SPEC § Incomplete answer).
    const planned = incomplete.length > 0 ? { ...batch, pendingComplete: false } : batch;
    const plan = planImport(records, planned, route.rules, today);
    return plan.ok
      ? ready({ plan: plan.value, leftOut, incomplete, to: pages.window.to })
      : failed(plan.error.kind);
  });
}

function prepareBalance(
  { route, accountId }: Job,
  { raw, rawRef }: StoredRaw,
): Ready<ReadyBalance> | Failed {
  const body = raw.balances;
  if (body === null) return failed("stored-invalid");
  return guarded(() => {
    const result = route.parseBalance(accountId, body, rawRef);
    if (!result.ok) return failed(result.error);
    return result.value.accountId === accountId
      ? ready({ day: raw.day, document: result.value })
      : failed("account-mismatch");
  });
}

// ---- One try ----

/** What to commit for the parts that succeeded; every other field of the state stays as it is. */
function changesOf(
  state: FetchState,
  today: IsoDate,
  transactions: ReadyTransactions | null,
  balance: ReadyBalance | null,
): ImportChanges {
  let next = state;
  let changes: Omit<ImportChanges, "state"> = {};
  if (transactions !== null) {
    const { plan, incomplete, to } = transactions;
    const { importedTo } = state;
    // The day stays after an incomplete answer, so that the next fetch asks again (SPEC § Incomplete answer).
    const stays = incomplete.length > 0 || (importedTo !== null && importedTo > to);
    next = {
      ...next,
      importedTo: stays ? importedTo : to,
      pendingTransactions: null,
    };
    changes = {
      insertRecords: plan.inserts.map((record) => ({ id: record.id, document: record })),
      updateRecords: plan.updates.map((record) => ({ id: record.id, document: record })),
      appendEvents: plan.events.map((event) => ({ day: today, event })),
    };
  }
  if (balance !== null) {
    next = { ...next, pendingBalance: null };
    changes = { ...changes, putBalance: balance };
  }
  return { ...changes, state: next };
}

/** Reads, parses and plans the parts that `pointers` name, and commits those that succeed. */
async function importOnce(
  job: Job,
  revision: number,
  state: FetchState,
  pointers: Pointers,
): Promise<ImportOutcome | Conflict> {
  // A raw response that both parts name is read once.
  const first = await readRaw(job, state, pointers.transactions);
  const second =
    pointers.balance === pointers.transactions
      ? first
      : await readRaw(job, state, pointers.balance);

  const transactions =
    first.kind === "ready" ? await prepareTransactions(job, revision, first.value) : first;
  if (transactions.kind === "conflict") return transactions;
  const balance = second.kind === "ready" ? prepareBalance(job, second.value) : second;

  let commitError: Failed | null = null;
  if (transactions.kind === "ready" || balance.kind === "ready") {
    const changes = changesOf(
      state,
      job.today,
      transactions.kind === "ready" ? transactions.value : null,
      balance.kind === "ready" ? balance.value : null,
    );
    const saved = await stored(() => job.imports.commit(job.accountId, revision, changes));
    if (!saved.ok) {
      if (saved.error.kind === "revision-conflict") return CONFLICT;
      commitError = failed("storage");
    }
  }

  return {
    transactions:
      transactions.kind === "ready"
        ? (commitError ?? importedCounts(transactions.value))
        : transactions,
    balance: balance.kind === "ready" ? (commitError ?? { kind: "saved" }) : balance,
  };
}

function importedCounts({
  plan,
  leftOut,
  incomplete,
}: ReadyTransactions): ImportOutcome["transactions"] {
  return {
    kind: "imported",
    inserted: plan.inserts.length,
    updated: plan.updates.length,
    events: plan.events.length,
    leftOut,
    // The outcome of a complete answer has no such key (SPEC § Incomplete answer).
    ...(incomplete.length > 0 ? { incomplete } : {}),
  };
}

// ---- All tries ----

/** Imports what the account's pointers name (SPEC § Import of a stored response). Sends no request. Never rejects. */
export async function importStored(
  imports: ImportRepository,
  route: BankRoute,
  accountId: string,
  today: IsoDate,
): Promise<ImportOutcome> {
  const job: Job = { imports, route, accountId, today };
  let first: Pointers | null = null;
  for (let tries = 1; ; tries += 1) {
    const read = await stored(() => imports.state(accountId));
    if (!read.ok) return bothFailed("storage");
    const { revision, state } = read.value;
    // Revision 0: nothing is saved for the account, so there are no pointers.
    if (revision === 0) return { transactions: NONE, balance: NONE };
    if (!isFetchState(state)) return bothFailed("stored-invalid");

    first ??= { transactions: state.pendingTransactions, balance: state.pendingBalance };
    // A pointer that is not the one of the first try was handled by another run, and is left to it.
    const pointers: Pointers = {
      transactions: state.pendingTransactions === first.transactions ? first.transactions : null,
      balance: state.pendingBalance === first.balance ? first.balance : null,
    };
    const outcome = await importOnce(job, revision, state, pointers);
    if (!("kind" in outcome)) return outcome;
    if (tries === MAX_TRIES)
      return {
        transactions: pointers.transactions === null ? NONE : failed("conflict"),
        balance: pointers.balance === null ? NONE : failed("conflict"),
      };
  }
}
