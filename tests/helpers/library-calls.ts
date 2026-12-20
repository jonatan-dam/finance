// Shared helpers for the tests of the library calls (src/actual-sync/library-calls.*.test.ts, T057): the app's
// `libraryCalls`, a stand-in for the Actual library in memory that records its calls, and the way an answer
// takes to the app. Test code only; all data is invented, and nothing here uses the Actual library or a network.
import { inspect } from "node:util";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type { ClientResult, EntryCreate } from "../../src/actual-sync/index.js";
// eslint-disable-next-line no-restricted-imports -- the app's own check of the answers, which is not exported
import * as messages from "../../src/actual-sync/library-messages.js";
import { m } from "./actual-sync.js";
import type {
  ActualLibrary,
  LibraryCalls,
  LibraryCallsOf,
  LibraryErrorKind,
  LibraryStart,
} from "./library-types.js";

// ---- The app's function ----

// The file is not part of the module's public API, and does not exist before the implementation.
// `import.meta.glob` is declared in library.ts.
const APP_FILES = import.meta.glob(["../../src/actual-sync/library-calls.ts"]);
const callsFile = ((await APP_FILES["../../src/actual-sync/library-calls.ts"]?.()) ?? {}) as Record<
  string,
  unknown
>;

export const libraryCalls: LibraryCallsOf = (load) => {
  const found = callsFile["libraryCalls"];
  if (typeof found !== "function") throw new Error("src/actual-sync has no libraryCalls yet");
  return (found as LibraryCallsOf)(load);
};

// ---- Values ----

export const START: LibraryStart = {
  serverUrl: "https://actual.example",
  budgetId: "synthetic-budget",
  apiKey: "synthetic-key",
  encryptionPassword: null,
  dataDir: "/synthetic/work-folder",
};

/** What `init` must get for `START`. */
export const INIT = {
  serverURL: "https://actual.example",
  sessionToken: "synthetic-key",
  dataDir: "/synthetic/work-folder",
  verbose: false,
} as const;

/** The budgets of SPEC § Synthetic examples: the downloaded one, and the same budget without an `id`. */
export const BUDGETS: readonly unknown[] = [
  { id: "local-1", groupId: "synthetic-budget" },
  { groupId: "synthetic-budget" },
];

/** The library's transaction `t1` of SPEC § Synthetic examples, with other fields where given. */
export const transaction = (
  other: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> => ({
  id: "e-1",
  account: "act-001",
  date: "2026-03-12",
  amount: -12_000,
  imported_id: "r1",
  cleared: true,
  reconciled: false,
  is_parent: false,
  is_child: false,
  transfer_id: null,
  ...other,
});

/** The entry that the app gets for `t1`, with other fields where given. */
export const readEntry = (other: Readonly<Record<string, unknown>> = {}) => ({
  actualId: "e-1",
  importedId: "r1",
  amount: -12_000,
  date: "2026-03-12",
  cleared: true,
  reconciled: false,
  split: false,
  transfer: false,
  ...other,
});

/** An object without one of its fields. */
export const without = (item: object, field: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(item).filter(([key]) => key !== field));

export const CREATES: readonly EntryCreate[] = [
  {
    importedId: "r1",
    date: "2026-03-12",
    amount: m(-12_000),
    payeeName: "GROCERY 1",
    cleared: true,
  },
  { importedId: "r2", date: "2026-03-13", amount: m(-5_000), payeeName: null, cleared: false },
];

/** Every `code` in the table of SPEC § Library calls, "Errors", with its kind. */
export const CODES: readonly (readonly [code: string, kind: LibraryErrorKind])[] = [
  ["network-failure", "unreachable"],
  ["network", "unreachable"],
  ["token-expired", "unauthorized"],
  ["unauthorized", "unauthorized"],
  ["budget-not-found", "budget-not-found"],
  ["missing-key", "password-required"],
  ["decrypt-failure", "wrong-password"],
  ["out-of-sync-migrations", "incompatible"],
];

/** An error as the library throws it. */
export const libraryError = (code: unknown, message = "an invented failure"): Error =>
  Object.assign(new Error(message), { code });

// ---- The stand-in library ----

export type LibraryMethod = keyof ActualLibrary;

/** What a method of the stand-in does when it is called. */
export type Answer = () => Promise<unknown>;

export const gives =
  (value: unknown): Answer =>
  () =>
    Promise.resolve(value);
export const rejects =
  (error: unknown): Answer =>
  () =>
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the library is not trusted
    Promise.reject(error);
export const throws =
  (error: unknown): Answer =>
  () => {
    throw error;
  };

/** Both ways in which a method can fail. */
export const FAILING = [
  ["rejects", rejects],
  ["throws", throws],
] as const;

export type Answers = Partial<Record<LibraryMethod | "load", Answer>>;

const NORMAL: Readonly<Record<LibraryMethod, Answer>> = {
  init: gives({}),
  downloadBudget: gives(undefined),
  getBudgets: gives(BUDGETS),
  loadBudget: gives(undefined),
  sync: gives(undefined),
  getServerVersion: gives({ version: "26.12.0" }),
  getAccounts: gives([{ id: "act-001", closed: false }]),
  getTransactions: gives([transaction()]),
  addTransactions: gives("ok"),
  updateTransaction: gives([]),
  deleteTransaction: gives([]),
};

/** One call to the library (or of `load`), with exactly the arguments that were given. */
export type LibraryCall = readonly [method: LibraryMethod | "load", ...args: unknown[]];

export type Session = {
  /** The calls as the app sees their results. */
  readonly client: LibraryCalls;
  /** Every call of `load` and of the library so far, in order. */
  readonly calls: LibraryCall[];
  /** Changes what methods do from now on. */
  readonly answer: (answers: Answers) => void;
  /** From now on, the replaced `fetch` has refused this first. */
  readonly refuse: (what: "redirect" | "address") => void;
  /** The results as `libraryCalls` gave them, before the app's check. */
  readonly results: unknown[];
};

/** `libraryCalls` with a stand-in library that works normally, apart from `answers`. */
export function session(answers: Answers = {}): Session {
  const now: Record<LibraryMethod | "load", Answer> = {
    ...NORMAL,
    load: gives(undefined),
    ...answers,
  };
  const calls: LibraryCall[] = [];
  const results: unknown[] = [];
  let refused: "redirect" | "address" | null = null;

  const method =
    (name: LibraryMethod) =>
    (...args: unknown[]): Promise<unknown> => {
      calls.push([name, ...structuredClone(args)]);
      return now[name]();
    };
  const library: ActualLibrary = {
    init: method("init"),
    downloadBudget: method("downloadBudget"),
    getBudgets: method("getBudgets"),
    loadBudget: method("loadBudget"),
    sync: method("sync"),
    getServerVersion: method("getServerVersion"),
    getAccounts: method("getAccounts"),
    getTransactions: method("getTransactions"),
    addTransactions: method("addTransactions"),
    updateTransaction: method("updateTransaction"),
    deleteTransaction: method("deleteTransaction"),
  };
  const loaded = { library, refused: () => refused };
  const inProcess = libraryCalls((...args) => {
    calls.push(["load", ...structuredClone(args)]);
    return now.load().then(() => loaded);
  });

  /** One answer as the app gets it: as JSON, then through the app's own check (SPEC "Checking answers"). */
  async function toApp<T>(
    call: () => Promise<ClientResult<unknown>>,
    isValue: messages.Check<T>,
  ): Promise<ClientResult<T>> {
    const result = await call();
    results.push(result);
    const message: unknown = JSON.parse(JSON.stringify({ id: 1, result }));
    return messages.checkAnswer(message, 1, isValue) ?? { ok: false, error: "invalid-response" };
  }

  const client: LibraryCalls = {
    open: (start) => toApp(() => inProcess.open(start), messages.isOpened),
    accounts: () => toApp(() => inProcess.accounts(), messages.isAccounts),
    entries: (id) => toApp(() => inProcess.entries(id), messages.isEntries),
    create: (id, creates) => toApp(() => inProcess.create(id, creates), messages.isNull),
    update: (update) => toApp(() => inProcess.update(update), messages.isNull),
    remove: (entry) => toApp(() => inProcess.remove(entry), messages.isNull),
    sync: () => toApp(() => inProcess.sync(), messages.isNull),
  };
  return {
    client,
    calls,
    answer: (changed) => void Object.assign(now, changed),
    refuse: (what) => (refused = what),
    results,
  };
}

/** A session that has opened the budget; `answers` hold from then on, and `calls` and `results` are empty. */
export async function opened(answers: Answers = {}): Promise<Session> {
  const s = session();
  expect(await s.client.open(START)).toStrictEqual(OPENED);
  s.calls.length = 0;
  s.results.length = 0;
  s.answer(answers);
  return s;
}

/** The names of the methods that were called, in order. */
export const named = (calls: readonly LibraryCall[]): string[] => calls.map(([name]) => name);

// ---- The seven calls ----

export const OPENED = { ok: true, value: { serverVersion: "26.12.0" } } as const;
export const DONE = { ok: true, value: null } as const;

/** One place where a call of the client needs the library to succeed. */
export type Site = {
  readonly name: string;
  /** The method of the library that can fail there. */
  readonly method: LibraryMethod;
  readonly make: (client: LibraryCalls) => Promise<ClientResult<unknown>>;
  /** The result when the library works normally. */
  readonly normal: ClientResult<unknown>;
};

const inOpen = (method: LibraryMethod): Site => ({
  name: `open, at ${method}`,
  method,
  make: (c) => c.open(START),
  normal: OPENED,
});

/** The steps of `open` that can fail it, after `load`, in their order. */
export const OPEN_SITES: readonly Site[] = [
  inOpen("init"),
  inOpen("downloadBudget"),
  inOpen("getBudgets"),
  inOpen("loadBudget"),
  inOpen("sync"),
];

export const UPDATE = {
  actualId: "e-1",
  importedId: "r1",
  changes: { date: "2026-03-12", amount: m(-12_550), cleared: true },
} as const;
export const DELETE = { actualId: "e-1", importedId: "r1" } as const;

export const LATER_SITES: readonly Site[] = [
  {
    name: "accounts",
    method: "getAccounts",
    make: (c) => c.accounts(),
    normal: { ok: true, value: [{ actualAccountId: "act-001", closed: false }] },
  },
  {
    name: "entries",
    method: "getTransactions",
    make: (c) => c.entries("act-001"),
    normal: { ok: true, value: [readEntry()] },
  },
  {
    name: "create",
    method: "addTransactions",
    make: (c) => c.create("act-001", CREATES),
    normal: DONE,
  },
  { name: "update", method: "updateTransaction", make: (c) => c.update(UPDATE), normal: DONE },
  { name: "remove", method: "deleteTransaction", make: (c) => c.remove(DELETE), normal: DONE },
  { name: "sync", method: "sync", make: (c) => c.sync(), normal: DONE },
];

/** Every place in the seven calls where a failure of the library fails the call. */
export const ALL_SITES: readonly Site[] = [...OPEN_SITES, ...LATER_SITES];

/** A session that is ready for the call of this site: opened first, unless the call is `open` itself. */
export const readyFor = (site: Site): Promise<Session> =>
  OPEN_SITES.includes(site) ? Promise.resolve(session()) : opened();

/** The result of the call when the library's method does `answer`, after a refusal if one is given. */
export async function resultAt(
  site: Site,
  answer: Answer,
  refused?: "redirect" | "address",
): Promise<ClientResult<unknown>> {
  const s = await readyFor(site);
  s.answer({ [site.method]: answer });
  if (refused) s.refuse(refused);
  const result = await site.make(s.client);
  expect(inspect(s.results, { depth: Infinity, showHidden: true })).not.toContain(MARK);
  return result;
}

/** A text that must never turn up in a result. */
export const MARK = "MARK";
