// The types of src/actual-sync/SPEC.md § The client › Library process (T054) and › Library calls (T057), copied
// from the SPEC. They are not exported from src/actual-sync/index.ts, and the files that will declare them do not exist before the
// implementation, so the tests use this copy. library.types.test.ts checks that the app's types are the same.
// Types only: the programs that tests start import this file too.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type {
  ActualClient,
  ActualClientErrorKind,
  EntryCreate,
  EntryDelete,
  EntryUpdate,
} from "../../src/actual-sync/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate, Money } from "../../src/core/index.js";

// ---- library-client.ts ----

export type ActualClientOptions = {
  readonly serverUrl: string;
  readonly budgetId: string;
  readonly apiKey: string;
  readonly encryptionPassword: string | null;
  readonly workDir: string;
  readonly repoDir: string;
  readonly stepTimeoutMs: number;
};

export type CreateLibraryClient = (
  options: ActualClientOptions,
  start: StartLibrary,
) => ActualClient;

// ---- library-process.ts ----

export type LibraryProcess = {
  send(message: ToLibrary): void;
  kill(): void;
  readonly gone: Promise<void>;
};

export type StartLibrary = (
  folder: string,
  onMessage: (message: unknown) => void,
) => LibraryProcess;

export type LibraryProgram = { readonly entry: string; readonly readable: readonly string[] };

export type LibraryStarter = (program: LibraryProgram) => StartLibrary;

// ---- library-messages.ts ----

export type LibraryStart = {
  readonly serverUrl: string;
  readonly budgetId: string;
  readonly apiKey: string;
  readonly encryptionPassword: string | null;
  readonly dataDir: string;
};

export type ToLibrary = { readonly id: number } & (
  | { readonly call: "open"; readonly start: LibraryStart }
  | { readonly call: "accounts" }
  | { readonly call: "entries"; readonly actualAccountId: string }
  | {
      readonly call: "create";
      readonly actualAccountId: string;
      readonly creates: readonly EntryCreate[];
    }
  | { readonly call: "update"; readonly update: EntryUpdate }
  | { readonly call: "remove"; readonly entry: EntryDelete }
  | { readonly call: "sync" }
);

export type LibraryErrorKind = Exclude<
  ActualClientErrorKind,
  "timeout" | "busy" | "work-folder" | "cleanup-failed"
>;

export type FromLibrary = {
  readonly id: number;
  readonly result:
    | { readonly ok: true; readonly value: unknown }
    | { readonly ok: false; readonly error: LibraryErrorKind };
};

// ---- library-serve.ts ----

export type LibraryCalls = Omit<ActualClient, "open" | "close"> & {
  open(start: LibraryStart): ReturnType<ActualClient["open"]>;
};

export type ServeLibrary = (calls: LibraryCalls) => void;

// ---- library-fetch.ts (SPEC § Library calls, T057) ----

export type GuardedFetch = {
  readonly fetch: typeof globalThis.fetch;
  refused(): "redirect" | "address" | null;
};

export type GuardFetch = (serverUrl: string, realFetch: typeof globalThis.fetch) => GuardedFetch;

// ---- library-calls.ts (SPEC § Library calls, T057) ----

export type ActualLibrary = {
  init(config: {
    readonly serverURL: string;
    readonly sessionToken: string;
    readonly dataDir: string;
    readonly verbose: false;
  }): Promise<unknown>;
  downloadBudget(budgetId: string, options?: { readonly password: string }): Promise<unknown>;
  getBudgets(): Promise<unknown>;
  loadBudget(localId: string): Promise<unknown>;
  sync(): Promise<unknown>;
  getServerVersion(): Promise<unknown>;
  getAccounts(): Promise<unknown>;
  getTransactions(accountId: string): Promise<unknown>;
  addTransactions(
    accountId: string,
    transactions: readonly NewTransaction[],
    options: { readonly learnCategories: false; readonly runTransfers: false },
  ): Promise<unknown>;
  updateTransaction(id: string, fields: EntryUpdate["changes"]): Promise<unknown>;
  deleteTransaction(id: string): Promise<unknown>;
};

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

export type LibraryCallsOf = (
  load: (start: LibraryStart) => Promise<LoadedLibrary>,
) => LibraryCalls;
