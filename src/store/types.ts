// Types of src/store § Withholding tables (T009) and § Scenarios (T015). Exported through
// src/store/index.ts.
import type { IsoDate, MoneyResult } from "../core/index.js";

/** Pinned description of one income year's table file; the caller fills every field from facts `tax.text_tables.<year>.*`. */
export type PinnedTablesSource = {
  readonly year: number;
  /** Direct download URL of the zip (`https:`). */
  readonly url: string;
  /** SHA-256 of the zip, 64 lowercase hex digits. */
  readonly zipSha256: string;
  /** Exact size of the zip in bytes; also the download cap. */
  readonly zipBytes: number;
  /** Name of the single entry in the zip. */
  readonly entryName: string;
  /** SHA-256 of the entry's uncompressed bytes, 64 lowercase hex digits. */
  readonly entrySha256: string;
  /** Exact uncompressed size of the entry in bytes; also the inflate cap. */
  readonly entryBytes: number;
};

/** The subset of the global `fetch` that the store uses; injected so tests never touch the network. */
export type FetchLike = (
  url: string,
  init: {
    readonly method: "GET";
    readonly redirect: "manual";
    readonly signal: AbortSignal;
    readonly headers: Readonly<Record<string, string>>;
  },
) => Promise<Response>;

/** Network settings for one fetch; the caller (a later CLI task) chooses the values. */
export type FetchTablesOptions = {
  readonly fetch: FetchLike;
  /** Whole fetch, all redirects and the body included; a positive safe integer. */
  readonly timeoutMs: number;
  /** Redirects followed at most; a non-negative safe integer. */
  readonly maxRedirects: number;
};

/** Which file a size or checksum error is about. */
export type TablesPart = "zip" | "entry";

/** Data-dependent failures; none of them is retried or replaced by a fallback. */
export type TablesError =
  | { readonly kind: "invalid-source"; readonly field: keyof PinnedTablesSource }
  | { readonly kind: "invalid-dir" }
  | { readonly kind: "missing"; readonly year: number; readonly path: string }
  | { readonly kind: "unreadable"; readonly year: number; readonly path: string }
  | {
      readonly kind: "size-mismatch";
      readonly year: number;
      readonly part: TablesPart;
      readonly expected: number;
      readonly actual: number;
    }
  | {
      readonly kind: "checksum-mismatch";
      readonly year: number;
      readonly part: TablesPart;
      readonly expected: string;
      readonly actual: string;
    }
  | {
      readonly kind: "bad-zip";
      readonly year: number;
      readonly reason:
        | "no-end-record"
        | "entry-count"
        | "entry-name"
        | "method"
        | "encrypted"
        | "zip64"
        | "inflate";
    }
  | { readonly kind: "http-status"; readonly year: number; readonly status: number }
  | {
      readonly kind: "redirect-refused";
      readonly year: number;
      readonly reason: "no-location" | "scheme" | "host" | "too-many";
    }
  | { readonly kind: "network"; readonly year: number }
  | { readonly kind: "timeout"; readonly year: number }
  | { readonly kind: "write-failed"; readonly year: number; readonly path: string };

/** Result of the table functions. */
export type TablesResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: TablesError };

// ---- Scenarios (T015): src/store/SPEC.md § Scenarios ----
// Port types, structurally identical to src/planner-web/SPEC.md § Local server (store may not import
// planner-web), and store's own types.

/** A saved scenario: an opaque JSON document with its revision (1 on create, +1 per update). */
export type ScenarioRecord = {
  readonly id: string;
  readonly revision: number;
  readonly document: unknown;
};

export type RepositoryError =
  | { readonly kind: "not-found" }
  | { readonly kind: "already-exists" }
  | { readonly kind: "revision-conflict" }
  | { readonly kind: "storage" };

/** Scenario persistence. Each call is atomic; documents are encrypted at rest. */
export type ScenarioRepository = {
  /** Every saved scenario, sorted by id. */
  list(): Promise<MoneyResult<readonly ScenarioRecord[], RepositoryError>>;
  get(id: string): Promise<MoneyResult<ScenarioRecord, RepositoryError>>;
  /** Saves with revision 1; `already-exists` if the id is taken. */
  create(id: string, document: unknown): Promise<MoneyResult<ScenarioRecord, RepositoryError>>;
  /** Saves with `revision + 1` only if the stored revision equals `revision`, else `revision-conflict`. */
  update(
    id: string,
    revision: number,
    document: unknown,
  ): Promise<MoneyResult<ScenarioRecord, RepositoryError>>;
  /** Deletes only if the stored revision equals `revision`, else `revision-conflict`. */
  remove(id: string, revision: number): Promise<MoneyResult<null, RepositoryError>>;
};

export type BaselineReadError =
  | { readonly kind: "missing" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "invalid-json" };

/** Reads the baseline document (parsed JSON) again on every call; there is no way to write it. */
export type BaselineSource = () => Promise<MoneyResult<unknown, BaselineReadError>>;

/** Arguments of `openStore`; the caller (composition root) resolves the path and key references. */
export type OpenStoreOptions = {
  /** Absolute path of the database file, no `..` segment (resolved from `store.path_ref`). */
  readonly path: string;
  /** The data key: exactly 32 bytes (resolved from `store.key_ref`). */
  readonly key: Uint8Array;
  /** SQLite busy timeout in milliseconds; an integer from 0 to 2147483647, the largest SQLite takes. */
  readonly busyTimeoutMs: number;
  /** Largest scenario document, in UTF-8 bytes of its JSON text; a positive safe integer. */
  readonly maxScenarioBytes: number;
};

/** Why a store could not be opened. Carries no path, key or library message. */
export type StoreOpenError =
  | { readonly kind: "open-failed" }
  | { readonly kind: "schema-too-new"; readonly found: number; readonly supported: number }
  | { readonly kind: "wrong-key" }
  | { readonly kind: "corrupt"; readonly reason: "unknown-tables" | "missing-key-check" };

/** An open store. Later tasks add more repositories next to `scenarios`. */
export type Store = {
  readonly scenarios: ScenarioRepository;
  /**
   * The `pushed` list of each configured account (T061, SPEC § Pushed lists). `openStore` always sets
   * it. The type stays optional because the approved tests check for its absence, which the lint rule
   * on unnecessary conditions refuses for a required field (task T061, Decisions).
   */
  readonly pushedLists?: PushedListRepository;
  /** What the imports keep per account (T065, SPEC § Import data). */
  readonly imports: ImportRepository;
  /** One sealed document per bank (T070, T071, SPEC § Consents). */
  readonly consents: ConsentRepository;
  /** The keys of the alerts that were sent (T109, SPEC § Sent alerts). */
  readonly sentAlerts: SentAlertRepository;
  /** The entered balances of each loan (T128, SPEC § Loan balances). */
  readonly loanBalances: LoanBalanceRepository;
  /** The entries about all funds, in one series (T137, SPEC § Investment entries). */
  readonly investmentEntries: InvestmentEntryRepository;
  /** Closes the database; idempotent. Every repository call after it gives `storage`. */
  close(): void;
};

// ---- Loan balances (T128): src/store/SPEC.md § Loan balances ----

/** The entered balances of each loan. Entries are only added. Each call is atomic; documents are encrypted at rest. */
export type LoanBalanceRepository = {
  /** Every document of the loan, in the order in which they were added; `[]` when there is none. */
  list(loanId: string): Promise<MoneyResult<readonly unknown[], RepositoryError>>;
  /** Adds one document after all others of the loan. */
  add(loanId: string, document: unknown): Promise<MoneyResult<null, RepositoryError>>;
};

// ---- Investment entries (T137): src/store/SPEC.md § Investment entries ----

/** The entries about all funds, in one series. Entries are only added. Each call is atomic; documents are encrypted at rest. */
export type InvestmentEntryRepository = {
  /** Every document, in the order in which they were added; `[]` when there is none. */
  list(): Promise<MoneyResult<readonly unknown[], RepositoryError>>;
  /** Adds the documents after all others, in the order given: all of them or none. */
  add(documents: readonly unknown[]): Promise<MoneyResult<null, RepositoryError>>;
};

// ---- Pushed lists (T061): src/store/SPEC.md § Pushed lists ----

/** The `pushed` list of each configured account. Each call is atomic; lists are encrypted at rest. */
export type PushedListRepository = {
  /** The ids saved for `accountId`; `[]` when none are saved, or when they were saved for another Actual account. */
  get(
    accountId: string,
    actualAccountId: string,
  ): Promise<MoneyResult<readonly string[], RepositoryError>>;
  /** Replaces whatever is saved for `accountId` with `ids`, saved for `actualAccountId`. */
  save(
    accountId: string,
    actualAccountId: string,
    ids: readonly string[],
  ): Promise<MoneyResult<null, RepositoryError>>;
};

// ---- Import data (T064, T065): src/store/SPEC.md § Import data ----

/** The fetch state of one account. `revision` is 0 and `state` is null when nothing is saved for the account. */
export type ImportAccountState = { readonly revision: number; readonly state: unknown };

/** One record: its id and its opaque document. */
export type ImportDocument = { readonly id: string; readonly document: unknown };

/** What one `commit` writes. An absent field changes nothing; `state` is always the full new state. */
export type ImportChanges = {
  readonly state: unknown;
  readonly deleteRaws?: readonly number[];
  readonly putRaw?: { readonly number: number; readonly document: unknown };
  readonly insertRecords?: readonly ImportDocument[];
  readonly updateRecords?: readonly ImportDocument[];
  readonly appendEvents?: readonly unknown[];
  /** Replaces the balance saved for that day, if any. */
  readonly putBalance?: { readonly day: IsoDate; readonly document: unknown };
};

/** Everything an import keeps. Each call is atomic; documents are encrypted at rest. */
export type ImportRepository = {
  state(accountId: string): Promise<MoneyResult<ImportAccountState, RepositoryError>>;
  /** Every record of the account, ascending by id, with the account's revision. */
  records(
    accountId: string,
  ): Promise<
    MoneyResult<
      { readonly revision: number; readonly records: readonly ImportDocument[] },
      RepositoryError
    >
  >;
  /** One raw response; `not-found` when there is none with this number. */
  raw(accountId: string, number: number): Promise<MoneyResult<unknown, RepositoryError>>;
  /** Events with a number above `after`, ascending; 0 gives all. */
  events(
    accountId: string,
    after: number,
  ): Promise<
    MoneyResult<readonly { readonly number: number; readonly document: unknown }[], RepositoryError>
  >;
  /** Every saved balance of the account, ascending by day. */
  balances(
    accountId: string,
  ): Promise<
    MoneyResult<readonly { readonly day: IsoDate; readonly document: unknown }[], RepositoryError>
  >;
  /** Writes all changes if the account's revision equals `revision`, else none. Returns the new revision. */
  commit(
    accountId: string,
    revision: number,
    changes: ImportChanges,
  ): Promise<MoneyResult<number, RepositoryError>>;
};

// ---- Consents (T070, T071): src/store/SPEC.md § Consents ----

/** What is stored for one bank. `revision` is 0 and `document` is null when nothing is saved. */
export type ConsentRecord = { readonly revision: number; readonly document: unknown };

/** One document per bank. Each call is atomic; documents are encrypted at rest. */
export type ConsentRepository = {
  get(bankId: string): Promise<MoneyResult<ConsentRecord, RepositoryError>>;
  /** Replaces the document if the stored revision equals `revision` (0: none yet). Returns the new revision. */
  save(
    bankId: string,
    revision: number,
    document: unknown,
  ): Promise<MoneyResult<number, RepositoryError>>;
  /** Every bank id with a saved document, ascending. Opens no document. */
  bankIds(): Promise<MoneyResult<readonly string[], RepositoryError>>;
};

// ---- Sent alerts (T109): src/store/SPEC.md § Sent alerts ----

/** The stored list. `revision` is 0 and `keys` is `[]` when nothing is saved. */
export type SentAlerts = { readonly revision: number; readonly keys: readonly string[] };

/** The one list of keys of sent alerts. Each call is atomic; the list is encrypted at rest. */
export type SentAlertRepository = {
  /** The whole list with its revision. */
  get(): Promise<MoneyResult<SentAlerts, RepositoryError>>;
  /** Replaces the whole list if the stored revision equals `revision` (0: none yet). Returns the new revision. */
  save(revision: number, keys: readonly string[]): Promise<MoneyResult<number, RepositoryError>>;
};

/** Arguments of `createBaselineSource`; the caller resolves `planner_web.baseline_path_ref`. */
export type BaselineSourceOptions = {
  /** Absolute path of the baseline JSON file, no `..` segment. */
  readonly path: string;
  /** Largest accepted file in bytes; a positive safe integer. */
  readonly maxBytes: number;
};

// ---- Access link file (T032): src/store/SPEC.md § Access link file ----

/** Why the file could not be written or removed. Carries no path, link or library message. */
export type AccessLinkFileError = { readonly kind: "not-replaceable" | "io-failed" };

/** The file that holds the current access link. */
export type AccessLinkFile = {
  /** Replaces the file's content with `link` and a line break, atomically and with mode 0600. */
  write(link: string): MoneyResult<null, AccessLinkFileError>;
  /** Deletes the file if it still holds the last link this object wrote; otherwise does nothing. */
  remove(): MoneyResult<null, AccessLinkFileError>;
};

// ---- Backup (T115): src/store/SPEC.md § Backup ----

/** Arguments of `writeStoreBackup`; the caller resolves the paths and keys and gives the time. */
export type StoreBackupOptions = {
  /** Absolute path of the store file, no `..` segment; the `path` of `openStore`. */
  readonly storePath: string;
  /** The data key of the store: exactly 32 bytes. Only checked against the store; it seals nothing here. */
  readonly storeKey: Uint8Array;
  /** Absolute path of an existing directory for the backup, no `..` segment. */
  readonly backupDir: string;
  /** The backup key: exactly 32 bytes, other bytes than `storeKey`. */
  readonly backupKey: Uint8Array;
  /** The time of the backup; it gives the file its name. */
  readonly now: Date;
  /** SQLite busy timeout in milliseconds, as in `OpenStoreOptions`. */
  readonly busyTimeoutMs: number;
  /** Largest store that is copied, in bytes; an integer from 1 to 1073741824. */
  readonly maxStoreBytes: number;
};

/** A written backup: the name of the file in `backupDir`, and its size in bytes. */
export type StoreBackup = { readonly fileName: string; readonly bytes: number };

/** Why no backup was written. Carries no path, key or library message. */
export type StoreBackupError =
  | {
      readonly kind:
        | "same-key"
        | "directory-missing"
        | "store-missing"
        | "store-unreadable"
        | "not-a-store"
        | "store-too-large"
        | "wrong-key"
        | "damaged"
        | "already-exists"
        | "write-failed";
    }
  | { readonly kind: "schema-too-new"; readonly found: number; readonly supported: number };

// ---- Restore (T116): src/store/SPEC.md § Restore ----

/** Arguments of `restoreStoreBackup`; the caller resolves the paths and keys. */
export type StoreRestoreOptions = {
  /** Absolute path of the backup file, no `..` segment. */
  readonly backupPath: string;
  /** Absolute path of the store file to make, no `..` segment. Its directory exists, and nothing has this name. */
  readonly storePath: string;
  /** The backup key: exactly 32 bytes, the key that the backup was written with. */
  readonly backupKey: Uint8Array;
  /** The data key of the store in the backup: exactly 32 bytes, other bytes than `backupKey`. Only checked. */
  readonly storeKey: Uint8Array;
  /** Largest store that is restored, in bytes; an integer from 1 to 1073741824, as in `StoreBackupOptions`. */
  readonly maxStoreBytes: number;
};

/** A restored store: the size of the new store file in bytes. */
export type StoreRestore = { readonly bytes: number };

/** Why nothing was restored. Carries no path, key or library message. */
export type StoreRestoreError =
  | {
      readonly kind:
        | "same-key"
        | "directory-missing"
        | "already-exists"
        | "journal-exists"
        | "backup-missing"
        | "backup-unreadable"
        | "backup-too-large"
        | "not-a-backup"
        | "backup-not-opened"
        | "not-a-store"
        | "wrong-store-key"
        | "damaged"
        | "write-failed";
    }
  | { readonly kind: "format-too-new"; readonly found: number; readonly supported: number }
  | { readonly kind: "schema-too-new"; readonly found: number; readonly supported: number };
