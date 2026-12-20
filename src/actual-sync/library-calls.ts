// What each call of the client does with the Actual library (SPEC.md § The client › Library calls). It runs in the
// library's process, which cannot read src/core, so this file imports only types. The app checks every value that
// is passed on ("Checking answers"); here nothing is corrected or filled in.
import type { IsoDate, Money } from "../core/index.js";
import type { GuardedFetch } from "./library-fetch.js";
import type { LibraryErrorKind, LibraryStart } from "./library-messages.js";
import type { LibraryCalls } from "./library-serve.js";
import type {
  ActualAccount,
  ActualEntry,
  ClientResult,
  EntryCreate,
  EntryUpdate,
} from "./types.js";

/** The part of `@actual-app/api` that the program uses. Its answers are not trusted, so they are `unknown`. */
export type ActualLibrary = {
  init(config: {
    readonly serverURL: string;
    readonly sessionToken: string;
    readonly dataDir: string;
    readonly verbose: false;
  }): Promise<unknown>;
  downloadBudget(budgetId: string, options?: { readonly password: string }): Promise<unknown>;
  /** The budgets in `dataDir` and on the server. */
  getBudgets(): Promise<unknown>;
  /** Opens a budget in `dataDir`. `localId` is the library's own id for it, not the budget id of the options. */
  loadBudget(localId: string): Promise<unknown>;
  sync(): Promise<unknown>;
  getServerVersion(): Promise<unknown>;
  getAccounts(): Promise<unknown>;
  /** Without dates it gives every transaction of the account. */
  getTransactions(accountId: string): Promise<unknown>;
  addTransactions(
    accountId: string,
    transactions: readonly NewTransaction[],
    options: { readonly learnCategories: false; readonly runTransfers: false },
  ): Promise<unknown>;
  updateTransaction(id: string, fields: EntryUpdate["changes"]): Promise<unknown>;
  deleteTransaction(id: string): Promise<unknown>;
};

/** A new transaction as the library takes it. `payee_name` is left out when the entry has no payee. */
export type NewTransaction = {
  readonly date: IsoDate;
  readonly amount: Money;
  readonly cleared: boolean;
  readonly imported_id: string;
  readonly payee_name?: string;
};

export type LoadedLibrary = {
  readonly library: ActualLibrary;
  readonly refused: GuardedFetch["refused"];
};

const FAILED = { ok: false, error: "failed" } as const;
const INVALID = { ok: false, error: "invalid-response" } as const;
const DONE = { ok: true, value: null } as const;

// ---- Errors ----

const KINDS: ReadonlyMap<unknown, LibraryErrorKind> = new Map([
  ["network-failure", "unreachable"],
  ["network", "unreachable"],
  ["token-expired", "unauthorized"],
  ["unauthorized", "unauthorized"],
  ["budget-not-found", "budget-not-found"],
  ["missing-key", "password-required"],
  ["decrypt-failure", "wrong-password"],
  ["out-of-sync-migrations", "incompatible"],
]);

/** The kind of a library error. Only its `code` is read: the rest can hold paths, ids or budget data. */
function kindOf(error: unknown): LibraryErrorKind {
  try {
    return KINDS.get((error as { readonly code?: unknown }).code) ?? "failed";
  } catch {
    return "failed"; // null or undefined, or `code` cannot be read
  }
}

/** Makes one call to the library. A throw counts as a rejection. */
async function attempt(
  { library, refused }: LoadedLibrary,
  call: (library: ActualLibrary) => Promise<unknown>,
): Promise<ClientResult<unknown>> {
  try {
    return { ok: true, value: await call(library) };
  } catch (error) {
    // The library reports a refusal of the replaced `fetch` as no contact, so a refusal comes first.
    const refusal = refused();
    if (refusal !== null)
      return { ok: false, error: refusal === "redirect" ? "redirected" : "failed" };
    return { ok: false, error: kindOf(error) };
  }
}

// ---- Answers ----

type Fields = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The items of a list of objects, or null when the value is anything else. */
function objectsIn(value: unknown): readonly Fields[] | null {
  if (!Array.isArray(value)) return null;
  const items: readonly unknown[] = [...(value as readonly unknown[])]; // a hole becomes undefined
  return items.every(isObject) ? items : null;
}

/** The library's own id of the downloaded budget, or null when not exactly one item has it. */
function localIdOf(budgets: unknown, budgetId: string): string | null {
  const ids = (objectsIn(budgets) ?? [])
    .filter(({ groupId }) => groupId === budgetId)
    .map(({ id }) => id)
    .filter((id): id is string => typeof id === "string" && id !== "");
  return ids.length === 1 ? (ids[0] ?? null) : null;
}

/** An account with the library's values as they are; the app checks them (`isAccounts`). */
const toAccount = ({ id, closed }: Fields) => ({ actualAccountId: id, closed }) as ActualAccount;

/** Whether the entry is one side of a transfer; null for a wrong `transfer_id`. */
function isTransfer(transferId: unknown): boolean | null {
  if (transferId === null || transferId === undefined) return false;
  return typeof transferId === "string" && transferId !== "" ? true : null;
}

/** An entry with the library's values as they are; the app checks them (`isEntries`). Null when it is refused here. */
function toEntry(item: Fields): ActualEntry | null {
  const transfer = isTransfer(item["transfer_id"]);
  // A split is given once, as its parent.
  if (transfer === null || item["is_child"] === true) return null;
  return {
    actualId: item["id"],
    importedId: item["imported_id"] ?? null,
    amount: item["amount"],
    date: item["date"],
    cleared: item["cleared"],
    reconciled: item["reconciled"],
    split: item["is_parent"],
    transfer,
  } as ActualEntry;
}

// ---- Calls ----

const toTransaction = (create: EntryCreate): NewTransaction => ({
  date: create.date,
  amount: create.amount,
  cleared: create.cleared,
  imported_id: create.importedId,
  ...(create.payeeName === null ? {} : { payee_name: create.payeeName }),
});

/** Opens the budget. The first step that fails gives the result. */
async function openBudget(
  loaded: LoadedLibrary,
  start: LibraryStart,
): Promise<ClientResult<{ readonly serverVersion: string | null }>> {
  const { serverUrl, budgetId, apiKey, encryptionPassword, dataDir } = start;

  const init = await attempt(loaded, (library) =>
    library.init({ serverURL: serverUrl, sessionToken: apiKey, dataDir, verbose: false }),
  );
  if (!init.ok) return init;

  const download = await attempt(loaded, (library) =>
    encryptionPassword === null
      ? library.downloadBudget(budgetId)
      : library.downloadBudget(budgetId, { password: encryptionPassword }),
  );
  if (!download.ok) return download;

  // The download does not tell whether the file could be opened; `loadBudget` does.
  const budgets = await attempt(loaded, (library) => library.getBudgets());
  if (!budgets.ok) return budgets;
  const localId = localIdOf(budgets.value, budgetId);
  if (localId === null) return INVALID;
  const load = await attempt(loaded, (library) => library.loadBudget(localId));
  if (!load.ok) return load;

  // Succeeds only when a budget is open and in step with the server.
  const sync = await attempt(loaded, (library) => library.sync());
  if (!sync.ok) return sync;

  const answer = await attempt(loaded, (library) => library.getServerVersion());
  const version = answer.ok && isObject(answer.value) ? answer.value["version"] : null;
  return { ok: true, value: { serverVersion: typeof version === "string" ? version : null } };
}

/** The calls for `serveLibrary`. `load` is called once, at the start of `open`. */
export function libraryCalls(load: (start: LibraryStart) => Promise<LoadedLibrary>): LibraryCalls {
  /** Set when `open` has succeeded. */
  let opened: LoadedLibrary | null = null;

  const ask = (
    call: (library: ActualLibrary) => Promise<unknown>,
  ): Promise<ClientResult<unknown>> =>
    opened === null ? Promise.resolve(FAILED) : attempt(opened, call);

  /** For a call that only changes something: what the library returns is not used. */
  const change = async (
    call: (library: ActualLibrary) => Promise<unknown>,
  ): Promise<ClientResult<null>> => {
    const result = await ask(call);
    return result.ok ? DONE : result;
  };

  return {
    async open(start) {
      let loaded: LoadedLibrary;
      try {
        loaded = await load(start);
      } catch {
        return FAILED;
      }
      const result = await openBudget(loaded, start);
      if (result.ok) opened = loaded;
      return result;
    },

    async accounts() {
      const answer = await ask((library) => library.getAccounts());
      if (!answer.ok) return answer;
      const items = objectsIn(answer.value);
      return items === null ? INVALID : { ok: true, value: items.map(toAccount) };
    },

    async entries(actualAccountId) {
      const answer = await ask((library) => library.getTransactions(actualAccountId));
      if (!answer.ok) return answer;
      const items = objectsIn(answer.value);
      if (items === null) return INVALID;
      const entries: ActualEntry[] = [];
      for (const item of items) {
        const entry = toEntry(item);
        if (entry === null) return INVALID;
        entries.push(entry);
      }
      return { ok: true, value: entries };
    },

    create(actualAccountId, creates) {
      if (creates.length === 0) return Promise.resolve(DONE);
      return change((library) =>
        library.addTransactions(actualAccountId, creates.map(toTransaction), {
          learnCategories: false,
          runTransfers: false,
        }),
      );
    },

    update: ({ actualId, changes }) =>
      change((library) => library.updateTransaction(actualId, changes)),

    remove: ({ actualId }) => change((library) => library.deleteTransaction(actualId)),

    sync: () => change((library) => library.sync()),
  };
}
