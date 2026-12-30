# Actual sync: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Pushes clean transactions to a self-hosted Actual Budget through `@actual-app/api`, using an API key
scoped to one budget, and reads Actual's balances back, so that they can be compared later (§Balances). It never writes
a balance.

The module has three parts:

- **Push** (T047, amended in T048): pure logic. From the stored records and what Actual holds now, it decides
  what to create, update, delete or leave alone.
- **Connection** (T049, amended in T050): one run that opens the budget, reads, plans, writes, reads back and
  closes. It reaches Actual through a small interface (ADR 0015).
- **The client** (T051 for the work folder; T053, amended in T054 to T056, for the library's process; T055, amended in
  T057, for the calls to the library): the implementation of that interface with `@actual-app/api`, and the private folder for its
  budget copy (ADR 0016, ADR 0017).

## Public API (TypeScript signatures)

All exports go through `src/actual-sync/index.ts`.

<a id="push"></a>

### Push

```ts
import type { IsoDate, Money } from "../core/index.js";

// ---- Accounts ----

/** The part of a configured account that push reads; an `AccountConfig` is assignable. */
export type PushAccountConfig = {
  readonly id: string;
  /** Absent when the account is not mapped to Actual. */
  readonly actual?: { readonly account_id: string; readonly start_date: IsoDate };
};

/** An account that exists in the Actual budget. */
export type ActualAccount = { readonly actualAccountId: string; readonly closed: boolean };

/** One account to push, with its place in Actual. */
export type PushTarget = {
  readonly accountId: string;
  readonly actualAccountId: string;
  /** First day that is pushed; the starting balance in Actual covers everything before it. */
  readonly startDate: IsoDate;
};

/** Why a configured account is not pushed. */
export type PushAccountIssue = {
  readonly accountId: string;
  readonly reason: "unmapped" | "not-found" | "closed";
};

/** Splits the configured accounts into those to push and those left out, in input order. Pure. */
export function resolvePushTargets(
  accounts: readonly PushAccountConfig[],
  actualAccounts: readonly ActualAccount[],
): { readonly targets: readonly PushTarget[]; readonly issues: readonly PushAccountIssue[] };

// ---- Input ----

/** The part of a stored transaction that push reads; ingest's `IngestRecord` is assignable. */
export type PushRecord = {
  readonly id: string;
  readonly accountId: string;
  readonly status: "pending" | "booked" | "vanished";
  readonly amount: Money;
  readonly bookingDate: IsoDate | null;
  readonly transactionDate: IsoDate;
  readonly description: string;
};

/** One entry as Actual holds it now. A split entry is given once, as its parent with the full amount. */
export type ActualEntry = {
  readonly actualId: string;
  /** The record id for entries this app created; null or any other text for all others. */
  readonly importedId: string | null;
  readonly amount: Money;
  readonly date: IsoDate;
  readonly cleared: boolean;
  /** True when the user has reconciled (locked) the entry in Actual. */
  readonly reconciled: boolean;
  readonly split: boolean;
  /** True when the entry is one side of a transfer between two accounts in Actual. */
  readonly transfer: boolean;
};

// ---- Plan ----

/** A new entry; `importedId` is the record id, unchanged. Category and notes are never set. */
export type EntryCreate = {
  readonly importedId: string;
  readonly date: IsoDate;
  readonly amount: Money;
  /** The record's description; null when it is "". */
  readonly payeeName: string | null;
  readonly cleared: boolean;
};

/** Changes to an entry this app created; holds only the fields that differ, at least one. */
export type EntryUpdate = {
  readonly actualId: string;
  readonly importedId: string;
  readonly changes: { readonly date?: IsoDate; readonly amount?: Money; readonly cleared?: boolean };
};

/** An entry to delete, because the bank dropped the pending item. */
export type EntryDelete = { readonly actualId: string; readonly importedId: string };

/** A difference that push leaves for the user. */
export type KeptEntry = {
  readonly importedId: string;
  readonly reason: "duplicate" | "locked" | "split" | "transfer" | "deleted";
};

/** What to do in one Actual account. Every list is sorted by `importedId`. */
export type PushPlan = {
  readonly target: PushTarget;
  readonly creates: readonly EntryCreate[];
  readonly updates: readonly EntryUpdate[];
  readonly deletes: readonly EntryDelete[];
  readonly kept: readonly KeptEntry[];
  /** The `pushed` list for the next run; saved only after every operation in the plan succeeded. */
  readonly pushedAfter: readonly string[];
};

/** Why no plan was made. Carries positions only, because record ids can hold amounts and text. */
export type PushError =
  | { readonly kind: "account-mismatch"; readonly index: number }
  | { readonly kind: "duplicate-record"; readonly index: number }
  | { readonly kind: "missing-booking-date"; readonly index: number }
  | { readonly kind: "invalid-date"; readonly source: "record" | "target"; readonly index: number | null };

export type PushResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: PushError };

/** Plans one account. `entries` is every entry in the Actual account; `pushed` is the last list saved for this target. Pure. */
export function planPush(
  target: PushTarget,
  records: readonly PushRecord[],
  entries: readonly ActualEntry[],
  pushed: readonly string[],
): PushResult<PushPlan>;

// ---- Balance ----

/** Balance of one Actual account. The bank's booked balance is comparable to `cleared`. */
export type ActualBalance = { readonly cleared: Money; readonly uncleared: Money };

/** Adds up all entries of one Actual account; a reconciled entry counts as cleared. Throws RangeError like core `sum`. Pure. */
export function actualBalance(entries: readonly ActualEntry[]): ActualBalance;
```

#### Who owns what

| Field in Actual | On creation | Afterwards |
|---|---|---|
| amount, date, cleared | from the record | the app: a later push puts them back to the record's values |
| payee | the record's description | the user |
| category, notes | not set | the user |

Only entries whose `importedId` equals the `id` of a given record belong to the app. Any other entry is
never changed, deleted or reported. That includes hand-typed entries, the starting balance, and entries
from other imports. A hand-typed entry that looks like a record is not matched to it: the app creates its
own entry, and the user deletes the extra one.

#### Values

- **Date**: `bookingDate` for a booked record, `transactionDate` for a pending one.
- **Cleared**: true for a booked record, false for a pending one.
- **Amount**: the integer øre value, unchanged and with the same sign. Actual's integer is the value times
  100 [V] (fact `actual.api.amount_integer_minor_unit`), which for NOK is øre, so nothing is multiplied,
  divided or rounded.
- **Valid date**: a string `YYYY-MM-DD` that names a real calendar day, as in `src/ingest/SPEC.md` §Dates.
  The check is an internal helper. It is not exported and adds no dependency.
- **Order**: strings are compared by UTF-16 code unit (`<`), never by locale.

#### Planning rules

1. **Validate.** Any `PushError` fails the account, and there is no partial plan. Checked: every record's
   `accountId` equals `target.accountId`; record ids are distinct (`index` is the later one); a booked
   record has a booking date; `transactionDate`, a non-null `bookingDate` and `target.startDate` are valid
   dates (`index` is null for the target). When several errors apply, which one is returned is not
   specified.
2. **Match.** A record's entries are those with `importedId` equal to its `id`. For each record, the first
   rule that applies decides:
   1. **Several entries.** None is touched. Keep with reason `duplicate`.
   2. **One entry, `vanished` record.** If the entry is reconciled, keep with reason `locked`. Else, if it is
      split, keep with reason `split`. Else, if it is a transfer, keep with reason `transfer`. Else delete
      it, even when the user has given it a category.
   3. **One entry, pending or booked record.** If date, amount and cleared all equal the record's values, do
      nothing. Else, if it is reconciled, keep with reason `locked`. Else, if it is split, keep with reason
      `split`. Else, if it is a transfer and the amount differs, keep with reason `transfer` and change
      nothing, not even a date or cleared status that also differs. Else update the fields that differ.
   4. **No entry, `vanished` record.** Do nothing.
   5. **No entry, date before `startDate`.** Do nothing. The start date only stops creation: an entry that
      already exists is still updated or deleted.
   6. **No entry, `id` in `pushed`.** The user deleted the entry or moved it to another account. Do not
      create it again. Keep with reason `deleted`.
   7. **No entry otherwise.** Create it.
3. **Next `pushed` list** (`pushedAfter`): sorted, without repeats. It holds every id in `pushed`, every
   record id that has an entry, and every created id. It leaves out the ids that rule 2.2 deletes and
   rule 2.4 finds. So an item that vanishes and comes back is created again, without its old category.

#### Transfers

The user can link an entry to another account in Actual as a transfer. Deleting one side then normally
deletes the other, and updating one side sets the other side's amount, but not its date or cleared status
[V] (fact `actual.api.transfer_side_effects`). The other side can be locked, or belong to another record.
So push never deletes a transfer or changes its amount. It still updates a date or cleared status when the
amount is equal, for example when a pending transfer is booked.

#### Repeated and interrupted pushes

- Actual itself is the main record of what has been pushed, because it is read before each plan. The
  `pushed` list only tells "never pushed" from "deleted by the user".
- A `pushed` list belongs to one target: one `accountId` together with one `actualAccountId`. When an
  account is mapped to another Actual account, the caller starts with an empty list, so everything from the
  start date is created there. The old entries stay where they are. `planPush` cannot check this; the store
  implements it (`src/store/SPEC.md` §Pushed lists, T061).
- The caller saves `pushedAfter` only after all operations have succeeded. If a push stops halfway, the
  next one reads Actual again and plans only what is missing. With `runPush` (§Connection), the list to save
  is `pushed` of a `done` account.
- A user who deletes an entry between an interrupted push and the next one gets it back once, because the
  list was not saved. This is accepted: a missing purchase is worse than one to delete again.

#### Balances

"Push balances" means reading back, never writing. The user enters the starting balance in Actual: the
bank's booked balance at the end of the day before `start_date`. For an account on the SB1 route, it also includes items
performed before `start_date` and booked later (T187, `src/reconcile/SPEC.md` §Balance check on the SB1 route). After a push, the connection reads the
entries again and returns `actualBalance` for each account. The push command compares it with the bank's balance
(`src/push-command/SPEC.md` §Balance in Actual, built by T113 and T114). The app never creates an opening balance or an adjustment entry.

#### Privacy

Record ids can contain amounts, dates and description text (`src/ingest/SPEC.md` §Keys). So record ids,
`importedId`s and plans are financial data: they are never logged or put in an error message. Counts,
configured account ids, `reason` values and error kinds may be logged.

<a id="connection"></a>

### Connection

One run reads Actual, plans each account with §Push, carries out the plans and reads the result back. It
talks to Actual only through `ActualClient`, a small interface that tests replace with a fake. §The client
describes the implementation with `@actual-app/api`.

```ts
// ---- The client (see §The client) ----

/** Why a client call failed. The kind is all there is: no message, path, URL, key or id. */
export type ActualClientErrorKind =
  | "unreachable" // no contact with the server
  | "redirected" // the server answered with a redirect, which is never followed (T053)
  | "timeout" // the call passed the time limit; its effect is unknown
  | "unauthorized" // the API key was refused
  | "budget-not-found"
  | "password-required" // end-to-end encrypted budget, no password configured
  | "wrong-password"
  | "incompatible" // the library cannot open this budget file
  | "invalid-response" // the answer does not have the expected form
  | "busy" // another run is using the client or its work folder
  | "work-folder" // the folder for the budget copy cannot be used
  | "cleanup-failed" // the budget copy could not be deleted
  | "failed"; // anything else

export type ClientResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ActualClientErrorKind };

/** Access to one Actual budget, for one run. Failures are values. */
export type ActualClient = {
  /** Connects and opens the budget as the server has it now. `serverVersion` is null when it cannot be read. */
  open(): Promise<ClientResult<{ readonly serverVersion: string | null }>>;
  /** Every account in the budget, closed ones included. */
  accounts(): Promise<ClientResult<readonly ActualAccount[]>>;
  /** Every entry in one account, whatever its date. */
  entries(actualAccountId: string): Promise<ClientResult<readonly ActualEntry[]>>;
  /** Adds new entries, without matching them to existing ones. */
  create(actualAccountId: string, creates: readonly EntryCreate[]): Promise<ClientResult<null>>;
  /** Changes exactly the fields in `changes`. */
  update(update: EntryUpdate): Promise<ClientResult<null>>;
  /** Deletes one entry. */
  remove(entry: EntryDelete): Promise<ClientResult<null>>;
  /** Succeeds only when the server has every change made so far. */
  sync(): Promise<ClientResult<null>>;
  /** Disconnects and deletes the local budget copy. Safe after any failure, also of `open`. */
  close(): Promise<ClientResult<null>>;
};

// ---- The run ----

/** One configured account with its stored data. */
export type PushRunAccount = {
  readonly config: PushAccountConfig;
  readonly records: readonly PushRecord[];
  /** The list saved after the last push to the same Actual account; empty for a new mapping. */
  readonly pushed: readonly string[];
};

export type PushRunOptions = {
  /** "preview" connects, reads and plans, but changes nothing. */
  readonly mode: "push" | "preview";
  /** Config `actual.max_deletes_per_account`. */
  readonly maxDeletes: number;
};

export type PushCounts = { readonly creates: number; readonly updates: number; readonly deletes: number };

/** The outcome for one account that exists and is open in Actual, or that was not reached. */
export type PushAccountOutcome =
  /** Everything is on the server. The caller saves `pushed`. */
  | {
      readonly accountId: string;
      readonly status: "done";
      readonly counts: PushCounts;
      readonly kept: readonly KeptEntry[];
      readonly pushed: readonly string[];
      readonly balance: ActualBalance;
      /** Operations that a new plan would still hold, for example because an Actual rule changed an entry. */
      readonly differences: number;
    }
  /** Preview only: what a push would do. */
  | { readonly accountId: string; readonly status: "planned"; readonly counts: PushCounts; readonly kept: readonly KeptEntry[] }
  /** The stored data gave no plan. Nothing was written in this account. */
  | { readonly accountId: string; readonly status: "invalid"; readonly error: PushError }
  /** The plan has more deletes than `maxDeletes`. Nothing was written in this account. */
  | { readonly accountId: string; readonly status: "too-many-deletes"; readonly counts: PushCounts }
  /** The run stopped before this account was done. It may be partly written; the next run completes it. */
  | { readonly accountId: string; readonly status: "not-done" };

export type PushStep =
  | "open" | "accounts" | "entries" | "plan" | "create" | "update" | "remove" | "sync" | "read-back" | "close";

export type PushRun = {
  /** Null when unknown, or when it is not a plain version string. */
  readonly serverVersion: string | null;
  /** Why the run stopped early; null when every account was handled. */
  readonly stopped: {
    readonly step: PushStep;
    readonly accountId: string | null;
    readonly error: ActualClientErrorKind | "unexpected";
  } | null;
  /** Set when closing failed. An unencrypted budget copy may then still be on disk. */
  readonly closeError: ActualClientErrorKind | "unexpected" | null;
  /** Accounts that are not mapped to an open Actual account, in input order. */
  readonly issues: readonly PushAccountIssue[];
  /** All other accounts, in input order. */
  readonly accounts: readonly PushAccountOutcome[];
};

/** One log line per client call. It holds nothing but these fields. */
export type PushLogEntry = {
  readonly step: PushStep;
  readonly accountId: string | null;
  /** Number of accounts or entries read or sent; null when it does not apply or the call failed. */
  readonly count: number | null;
  readonly error: ActualClientErrorKind | "unexpected" | null;
};

/** Pushes or previews the given accounts, one at a time. Rejects only with RangeError, for a wrong argument. */
export function runPush(
  client: ActualClient,
  accounts: readonly PushRunAccount[],
  options: PushRunOptions,
  log?: (entry: PushLogEntry) => void,
): Promise<PushRun>;
```

#### Order of a run

1. **Arguments.** `mode` must be exactly `"push"` or `"preview"`, `maxDeletes` must be a safe integer of 0 or
   more, and every `config.id` must be different. Otherwise `runPush` rejects with `RangeError` before any
   client call. The mode is checked at run time too, so that a mistyped value can never lead to a write.
2. **Nothing to do.** When no account has `config.actual`, no client call is made. Every account gets the
   issue `unmapped`.
3. **Open.** `open`, then `accounts`, then `resolvePushTargets`. Without any target, only `close` follows.
4. **Each target, in input order:**
   1. `entries`, then `planPush`. A `PushError` gives `invalid`, and the run goes on with the next account.
   2. More deletes than `maxDeletes` gives `too-many-deletes`, in both modes. Exactly `maxDeletes` is allowed.
      The run goes on with the next account. This repeats on every run until the user raises the limit or
      deletes the entries in Actual.
   3. In preview mode the outcome is `planned`, and nothing below is done.
   4. If the plan has no operations, the account is `done`, with the balance from the entries already read.
   5. `create` with the whole `creates` list in one call, then `update` one by one, then `remove` one by one,
      each in plan order. Empty lists give no call. Creates go first, because a missing purchase is worse
      than one too many.
   6. `sync`, then `entries` once more (step `read-back`). The account is now `done`.
5. **Close.** `close` is called exactly once whenever `open` was called, whatever happened in between.

Each account is read right before it is written, so that an entry the user has just locked is seen as late
as possible. Only one client call runs at a time.

#### What a finished account returns

- `pushed` is the plan's `pushedAfter`, without created ids that have no entry at read-back. Otherwise the
  next run would take such an entry for one the user had deleted, and the purchase would stay missing.
- `balance` is `actualBalance` of the entries read last.
- `differences` is the number of creates, updates and deletes that `planPush` gives for the entries read
  last and the returned `pushed`. It is normally 0. A user's Actual rule that changes the amount, date or
  cleared status of a new entry makes it higher. The app does not try again in the same run.
- `counts` and `kept` come from the plan.

#### Failures

- A client call that returns an error stops the run, and so does one that throws or rejects (`unexpected`).
  An exception from planning or adding up also gives `unexpected` (step `plan`, or `read-back` after a
  sync), and so does a `PushError` at the read-back, where the same records have already been planned once.
  The text of an exception is never kept.
- After a stop, only `close` is called. The account in progress and all later ones are `not-done`. Accounts
  that were already handled keep their outcome. If the run stops in `open` or `accounts`, accounts without
  `config.actual` still get `unmapped` and all others are `not-done`.
- Nothing is retried. The next scheduled run reads Actual again and plans what is missing (§Push, "Repeated
  and interrupted pushes"). A failed call may still have had an effect, and `close` may still send partial
  changes to the server; both are covered by that rule.
- A failed `close` sets `closeError` and changes no outcome. It is a security finding, because a budget copy
  may be left on disk. The caller must report it.

#### Logging and privacy

- `log` is called once after each client call, `close` included, and never for planning. `count` is the
  length of the list for `accounts`, `entries`, `read-back` and `create`, 1 for a successful `update` or
  `remove`, and null otherwise.
- An exception from `log` is ignored, and the run goes on. `log` must be synchronous: a promise that it
  returns is not awaited, and its rejection is the caller's to handle.
- `kept` and `pushed` hold record ids and are financial data (§Push, Privacy), and so are balances. They are
  in the result for the caller, never in a log entry.
- `serverVersion` comes from the server. It is passed on only when it matches `^[0-9A-Za-z.+-]{1,32}$`, else
  it is null.

<a id="the-client"></a>

### The client

The client implements `ActualClient` with `@actual-app/api` (ADR 0015, ADR 0016, ADR 0017). It has three parts:

- **Work folder** (T051): the private folder for the unencrypted budget copy. Specified here.
- **Library process** (T053, amended in T054 to T056): the child process that loads the library, the messages to
  and from it, the time limits and `close`. It is built and tested with stand-in programs, without the library.
- **Library calls** (T055, amended in T057 and T058): the program that loads the library, what each call does there, and the
  function `createActualClient` that the app uses. It is built in two tasks (§Library calls).

#### Work folder

```ts
/** Why the work folder cannot be used. The kind is all there is: no path and no system message. */
export type WorkFolderError = Extract<ActualClientErrorKind, "work-folder" | "busy" | "cleanup-failed">;

export type WorkFolderResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: WorkFolderError };

export type WorkFolderOptions = {
  /** Config `actual.work_dir`. */
  readonly workDir: string;
  /** Absolute path of this repository; a work directory inside it is refused. */
  readonly repoDir: string;
};

/** The private folder of one run. The work directory stays locked until `remove`. */
export type WorkFolder = {
  /** Absolute path, with symbolic links resolved. */
  readonly path: string;
  /** Deletes the folder with everything in it and releases the lock. Safe to call again. */
  remove(): WorkFolderResult<null>;
};

/** Locks the work directory, deletes what crashed runs left, and creates an empty private folder. */
export function openWorkFolder(options: WorkFolderOptions): WorkFolderResult<WorkFolder>;
```

Both functions are synchronous, never throw for input of the declared types, and never print anything.

**Opening**, in this order. The first rule that fails gives the result.

1. **Paths.** `workDir` and `repoDir` are absolute, and `workDir` has no `..` segment. Both exist, and
   `workDir` is a directory. Otherwise `work-folder`. A symbolic link to a directory is followed, as for the
   secrets directory. From here on only the resolved path is used.
2. **Repository.** The work directory is not the repository's directory and not below it, compared on
   resolved paths and by whole path segments. Otherwise `work-folder`.
3. **Access.** Neither the group nor other users have any access (`mode & 0o077` is 0). Otherwise
   `work-folder`. Up to this point nothing on disk has been changed.
4. **Lock.** The lock file is `actual-lock` in the work directory. If it is missing, it is created empty, with
   mode 0600. If it turns up between the check and the creation, because another run starts at the same moment,
   it is checked again and used like any existing lock file. Anything there but a regular file gives
   `work-folder`. The run opens it with `node:sqlite` and starts an exclusive transaction without waiting. When
   another run has the lock or is taking it, also in the same process, the result is `busy`. Any other failure
   gives `work-folder`. Nothing is ever written in the file, and it is never deleted.
5. **Leftovers.** Every directory directly in the work directory whose name matches
   `^actual-run-[0-9a-f]{32}$` is deleted with its contents ("Deleting" below). If any cannot be deleted, the
   others still are, and the result is `cleanup-failed`. If the work directory cannot be listed, it is
   `work-folder`. Everything else is left alone: other names, and files or symbolic links with such a name.
6. **New folder.** A new directory `actual-run-` plus 32 random hex digits, with mode 0700. If it cannot be
   created, the result is `work-folder`.

An error in step 5 or 6 releases the lock.

**Simultaneous starts.** When several runs start at the same moment, at most one opens a folder. SQLite can refuse
all of them [L]; each then gives `busy`, and the next scheduled run continues.

**Keeping the lock.** The lock holds until `remove` is called or the process ends, also when the caller no longer
has a reference to the `WorkFolder`. The module therefore keeps its own reference to the database connection, because
Node.js may close a connection that nothing refers to [L]. A caller that forgets `remove` thus gets `busy` later in the
same process, and the next process deletes the folder.

While the lock is held, the process must not open the lock file in any other way. On Linux, closing it would
also drop the SQLite lock [V] (fact `sqlite.lock_release`). So an existing lock file is inspected without opening
it, and a missing one is created with a call that fails if the file exists. A second copy of SQLite in the same
process, such as the one in `better-sqlite3`, does not see the lock and can drop it too [V] (same fact). It must
never open the lock file.

**Removing.** `remove` deletes the folder ("Deleting" below). Then it releases the lock, also when the deletion failed
(`cleanup-failed`). A later call returns the same result again without touching the disk. After a failure, the
next run tries again (step 5) and stops with `cleanup-failed` until it succeeds.

**Deleting**, for leftovers and for `remove`:

- The deletion goes on after an item that cannot be deleted. In the end only such items and the directories above
  them are left, so that as little of the budget copy as possible stays on disk.
- It succeeds only when nothing is left at the folder's path. An item that is already gone counts as deleted.
- A symbolic link is deleted, never followed. For `remove` this also holds for a link at the folder's own path.
- Permissions are never changed to make a deletion possible.

**Limits.** Deleting does not overwrite the data, which is one more reason for a memory-backed directory. The
work directory must be on a local file system, because SQLite advises against network file systems, where locks
can fail [V] (fact `sqlite.lock_release`). Nothing else may delete the lock file during a run, for example a
service that cleans up old files: a second run would then create a new one and not see the first run. The app
does not protect itself against another program of the same user that changes the work directory during a deletion.

#### Library process

Of this, `index.ts` exports only the type `ActualClientOptions`, together with `createActualClient` (§Library calls).
Until that is implemented, only tests use these files.

```ts
// ---- library-client.ts: the client in the app's process ----

export type ActualClientOptions = {
  /** Config `actual.server_url`. */
  readonly serverUrl: string;
  /** The value behind `actual.budget_ref`. */
  readonly budgetId: string;
  /** The value behind `actual.api_key_ref`. */
  readonly apiKey: string;
  /** The value behind `actual.encryption_password_ref`; null when that is not configured. */
  readonly encryptionPassword: string | null;
  /** Config `actual.work_dir`. */
  readonly workDir: string;
  /** Absolute path of this repository. */
  readonly repoDir: string;
  /** Config `actual.step_timeout_ms`. */
  readonly stepTimeoutMs: number;
};

/** A client for one run. Nothing is opened or started before `open`. Throws RangeError for a wrong time limit. */
export function createLibraryClient(options: ActualClientOptions, start: StartLibrary): ActualClient;

// ---- library-process.ts: starting and ending the process ----

/** One started process. */
export type LibraryProcess = {
  /** Sends one message. Never throws; a message to a process that is gone is dropped. */
  send(message: ToLibrary): void;
  /** Ends the process at once with SIGKILL. Safe to call again. */
  kill(): void;
  /** Resolves when the process is gone or could not be started. Never rejects. */
  readonly gone: Promise<void>;
};

/**
 * Starts the process for a work folder. `onMessage` gets every message from it, unchecked, and `undefined` for a
 * broken line ("Message channel" below). Never throws.
 */
export type StartLibrary = (folder: string, onMessage: (message: unknown) => void) => LibraryProcess;

/**
 * The program to run, and the only files and directories, next to the work folder, that it may read. Every path is
 * absolute and has no `*`.
 */
export type LibraryProgram = { readonly entry: string; readonly readable: readonly string[] };

/** Gives the function that starts `program`. Starts nothing itself. Throws RangeError for a wrong path. */
export function libraryStarter(program: LibraryProgram): StartLibrary;

// ---- library-messages.ts: the messages, types and checks only ----

/** The longest line that the app accepts from the process, in UTF-16 code units, without the line feed. */
export const MAX_MESSAGE_LENGTH = 16_777_216;

export type LibraryStart = {
  readonly serverUrl: string;
  readonly budgetId: string;
  readonly apiKey: string;
  readonly encryptionPassword: string | null;
  /** The work folder. */
  readonly dataDir: string;
};

/** One call. `id` is 1 for the first message and goes up by 1. */
export type ToLibrary = { readonly id: number } & (
  | { readonly call: "open"; readonly start: LibraryStart }
  | { readonly call: "accounts" }
  | { readonly call: "entries"; readonly actualAccountId: string }
  | { readonly call: "create"; readonly actualAccountId: string; readonly creates: readonly EntryCreate[] }
  | { readonly call: "update"; readonly update: EntryUpdate }
  | { readonly call: "remove"; readonly entry: EntryDelete }
  | { readonly call: "sync" }
);

/** The kinds that the program may report. The app itself decides the other four. */
export type LibraryErrorKind = Exclude<ActualClientErrorKind, "timeout" | "busy" | "work-folder" | "cleanup-failed">;

/** The one answer to the call with the same `id`. */
export type FromLibrary = {
  readonly id: number;
  readonly result:
    | { readonly ok: true; readonly value: unknown }
    | { readonly ok: false; readonly error: LibraryErrorKind };
};

// ---- library-serve.ts: the program's side ----

/** What the program does for each call. §Library calls has the real ones; tests also use stand-ins. */
export type LibraryCalls = Omit<ActualClient, "open" | "close"> & {
  open(start: LibraryStart): ReturnType<ActualClient["open"]>;
};

/** Answers the app's messages with `calls`, and ends the process when the app's process is gone. */
export function serveLibrary(calls: LibraryCalls): void;
```

**Opening.** `open` opens the work folder with `openWorkFolder`. An error from it is the result of `open`, and no
process is started. If the folder's path contains a `*`, the folder is removed again, no process is started, and the
result is `work-folder` ("Paths" below). Otherwise it starts one process and sends the `open` message.

**Calls.** Each call sends one message and waits for its answer. The client then gives the answer's value or error
kind. After an error from `accounts`, `entries`, `create`, `update`, `remove` or `sync`, the next call works as usual.

**Calls out of order** give `failed`, send no message and do not disturb a call in progress: any call but `close`
before `open` has succeeded or after it has failed, a second `open`, a call during another one, and any call but
`close` after `close` or after the process has been ended.

**Time limit.** Each call has `stepTimeoutMs` from the moment it is made; for `open` that includes the start of the
process. When it passes, the result is `timeout` and the process is ended. Opening and removing the work folder are
synchronous and cannot be interrupted, so they can make a call longer. `stepTimeoutMs` must be an integer from 1 to
2147483647, the longest delay that a Node.js timer keeps [L].

**When the process ends by itself**, or could not be started, the call in progress gives `failed` at once. An answer
that the process sent just before it ended may be lost; the call then gives `failed` too.

**Message channel** (T055, amended in T056). The two processes talk over two plain pipes. The app writes to the
program's standard input, and the program writes its answers to file descriptor 3. Node's built-in message channel is
not used: broken data in it throws an uncaught exception in the app, with the data in the error text, and `close` is
then never called [L].

- One message is one line: JSON in UTF-8 and then a line feed. JSON writes a line feed inside a text as `\n`, so a
  line feed always ends a message.
- The app puts the lines together from the pieces that arrive, whatever their size.
- A line is *broken* when it is not valid UTF-8, when it is not JSON, which includes an empty line and a line that starts
  with a byte order mark, or when it is longer than `MAX_MESSAGE_LENGTH`. Wrong bytes are never replaced, because that could change an id unnoticed. A line
  that is too long is broken as soon as the limit is passed, without waiting for its end, and the rest of it is not
  kept. `onMessage` gets `undefined` for a broken line. That is never a right message, so
  the rules in "Checking answers" apply.
- When the pipe with the answers ends, or a pipe fails, the app ends the process at once, because it can no longer
  answer. Whole lines that arrived before that are used first. A last line without its line feed is dropped. The call
  in progress, or else the next one, gives `failed`, as when the process ends by itself.
- A process that closes its standard input is only noticed when the app sends the next message and that fails.
- Nothing that arrives on the pipe, and no failure of a pipe, throws in the app.

`MAX_MESSAGE_LENGTH` is a technical limit and not a config option. It is low enough that reading one hostile line does
not use up the app's memory, also when the line comes in very many small pieces: that would end the app without `close`,
and the budget copy would stay on disk. It leaves
room for about 50,000 entries in one account, at about 320 characters each [L]. The entries of a larger account give
`invalid-response`. The app's own messages have no maximum length.

**Checking answers.** The process runs code that the app does not trust, so every message is checked. A message is
wrong when it is not exactly a `FromLibrary` with the `id` of the call in progress, has an error kind outside
`LibraryErrorKind`, or has a value of the wrong form:

| Call | Form of the value |
|---|---|
| `open` | `serverVersion`, a string or null |
| `accounts` | a list of `ActualAccount`; every `actualAccountId` is different and not empty |
| `entries` | a list of `ActualEntry`; every `actualId` is different and not empty, `amount` is a safe integer, `date` is a valid date (§Push, Values) |
| the others | null |

Objects have exactly the keys of their type. A wrong message ends the process. The call in progress gives
`invalid-response`; without one, the next call gives `failed`. Messages from a process that the client has ended are
ignored.

**Closing.** `close` works at any time and never calls the library's own shutdown, because that syncs first and hides a
failure [V] (fact `actual.api.sync_behaviour`).

1. A call in progress gives `failed` at once, and no more messages are sent.
2. The process is ended with SIGKILL.
3. When it is gone, the work folder is removed. The result is that of `remove`.
4. If the process is not gone within the time limit, the result is `timeout`. The folder and its lock stay until the
   process is gone, and the folder is then still removed. Until that, another run gives `busy`.

Without an open work folder, `close` does nothing and gives `ok`. A later `close` gives the same result as the first,
at the same time as it or later, and does nothing more. After `close`, the client keeps no timer or channel open that
would stop the app's process from ending.

**What the process gets.** It is started with the Node.js program that runs the app and these limits:

- *Values* come only in messages. The API key and the encryption password are in the `open` message and nowhere else:
  not in arguments, environment variables, files, or later messages.
- *Environment*: empty. That includes `NODE_V8_COVERAGE`, which Node.js otherwise passes on by itself [L]. Node.js
  options of the app's process are not passed on.
- *Working directory*: the work folder, because the library puts its budget copy in the working directory when no
  other is given [V] (fact `actual.api.local_budget_copy`).
- *Output*: the standard output and the standard error lead nowhere, because the library always prints warnings and
  errors, which can hold budget data [V] (fact `actual.api.console_output`). The only other files that the app
  opens for it are the two pipes of the message channel. It can also inherit open files from the program that started
  the app (§ Open questions).
- *Permissions*: Node's permission model is on (`--permission`). The process reads only `readable` and the work folder,
  writes only in the work folder, and cannot start a process or a worker thread. Network access and native add-ons are
  allowed, because the library needs them. The model also refuses every fsync, so the program writes its files without
  one (§Library calls, "Writing files without fsync"; ADR 0018).
- *Certificates*: `--use-system-ca`, so the operating system's certificate authorities are trusted too. No option or
  variable turns certificate checks off.

**Paths.** In a path given to the permission model, a `*` grants every path with the same beginning, and the rest of
the path is ignored [V] (fact `node.permission_model`). So no path with a `*` is ever given to it:

- *Work folder*: `open` refuses it ("Opening" above). The path is checked with symbolic links resolved, so a link
  without a `*` to a directory with one is refused, and a link with a `*` to a directory without one is fine.
- *Program*: `libraryStarter` throws `RangeError` when `entry` or a path in `readable` contains a `*` or is not
  absolute. These paths come from the app's code, so this is a programming error. The message holds no path.

**The program's side.** `serveLibrary` gives each message to the function with the same name and answers once. A
function that throws or rejects gives `failed`; its text is never sent. When its standard input ends, because the app
closed the pipe or is gone, the process ends at once, also during a call.

**Limits.** These limits are no complete barrier against a compromised library:

- Native add-ons can get around the permission model [L], and network access is not limited to one server [V].
- Symbolic links in `readable` are followed, also to files outside it [V].
- The process can send signals to other processes of the same user, the app's own included [V]. SIGUSR1 makes a
  Node.js process open its inspector, which can run any code in it [V]. With network access, a compromised library
  could take over the app that way [L]. Starting the app with `--disable-sigusr1` closes this way [L]. This module does
  not check it; the push command refuses to start without it (`src/push-command/SPEC.md` §Entry file). It protects only
  the process that has it, not other Node.js processes of the same user. Other signals can still stop the app; only a
  separate user for the library would prevent that [L].

The source for these three is the fact `node.permission_model`.

A process that is busy in synchronous code does not notice that the app's process was killed, until that code ends
[L]. Its folder is then deleted by the next run, or gives `cleanup-failed` there.

<a id="requirements-for-the-library-calls"></a>

#### Library calls

This is built in two tasks, each tested and merged on its own:

1. T057: `library-fetch.ts` and `library-calls.ts`, tested with a stand-in library and servers on localhost. It adds no
   dependency and exports nothing from `index.ts`. Until the second task, only tests use these files.
2. T058: `library-main.ts`, `create-client.ts`, `library-write-file.ts` (amended after ADR 0018), the export of
   `createActualClient`, the dependency on `@actual-app/api`, every test with the real library, and tests for four
   points of T057 (B16).

```ts
// ---- create-client.ts: createActualClient is exported from index.ts, together with the type ActualClientOptions ----

/** The client for one run, with the real library. Starts nothing before `open`. Throws RangeError like `createLibraryClient` and `libraryStarter`. */
export function createActualClient(options: ActualClientOptions): ActualClient;

/** The program that `createActualClient` starts. Derived from this file's own location only; not exported from index.ts. */
export function actualLibraryProgram(): LibraryProgram;

// ---- library-main.ts: the program. It exports nothing, and no other file of the app imports it. ----

// ---- library-write-file.ts: writing files without fsync (ADR 0018). Not exported from index.ts. ----

/** The part of `fs.promises` that the program changes. */
export type FilePromises = {
  writeFile(file: unknown, data: unknown, ...rest: unknown[]): Promise<unknown>;
};

/** A `writeFile` that calls `writeFile` with the same arguments, except that `flush` is left out of an options object. */
export function withoutFlush(writeFile: FilePromises["writeFile"]): FilePromises["writeFile"];

/** Replaces `fs.promises.writeFile` with `withoutFlush` of it. Changes nothing else. */
export function removeFlush(fs: { readonly promises: FilePromises }): void;

// ---- library-fetch.ts: the replacement for the global fetch ----

export type GuardedFetch = {
  readonly fetch: typeof globalThis.fetch;
  /** What was refused first in this process; null when nothing was. */
  refused(): "redirect" | "address" | null;
};

/** Wraps `realFetch` so that it reaches only the origin of `serverUrl` and follows no redirect. */
export function guardFetch(serverUrl: string, realFetch: typeof globalThis.fetch): GuardedFetch;

// ---- library-calls.ts: what each call does with the library ----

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

export type LoadedLibrary = { readonly library: ActualLibrary; readonly refused: GuardedFetch["refused"] };

/** The calls for `serveLibrary`. `load` is called once, at the start of `open`. */
export function libraryCalls(load: (start: LibraryStart) => Promise<LoadedLibrary>): LibraryCalls;
```

Method names, parameters and returned fields are [V] (facts `actual.api.read_write_methods`, `actual.api.open_methods`,
`actual.api.payee_name`, `actual.api.api_key_login` and `actual.api.import_matching`), apart from the points under
§Open questions.

**The program.** `library-main.ts` calls `serveLibrary` with `libraryCalls`. Its `load` first replaces the global
`fetch` with the one from `guardFetch`, then calls `removeFlush` with `node:fs`, and only then loads `@actual-app/api`,
because the library probably keeps the `fetch` that it finds when it is loaded [L]. No other file imports the package,
and loading `index.ts` does not load it. The program prints nothing itself.

**Writing files without fsync** (T058, amended after ADR 0018). Under Node's permission model every fsync is refused
with the code `ERR_ACCESS_DENIED`, whatever paths are allowed [L, tried on Node.js 26.13.1 on 2026-12-21] (fact
`node.permission_fsync`). The library saves its budget files with `fs.promises.writeFile(..., { flush: true })` [V, read
in the dist code of 26.12.0], so without a change every save fails and `open` gives `failed` after about 9 s. No limit of
§Library process is loosened and the library is not patched. Instead:

- `withoutFlush(writeFile)` gives a function that calls `writeFile` once, with the same number of arguments in the same
  order. When the third argument is an object (not null) with an own property `flush`, whatever its value, it is
  replaced by a new object with the other own enumerable properties of it and without `flush`. The caller's object is
  never changed. Every other argument, also an options text such as `"utf8"`, is passed on as it is. What `writeFile`
  returns, its promise included, is returned unchanged, and a rejection reaches the caller unchanged.
- `removeFlush(fs)` sets `fs.promises.writeFile` to `withoutFlush` of the `writeFile` that was there. No other property of
  `fs` or `fs.promises` changes. The callback `writeFile`, `writeFileSync`, `appendFile` and `FileHandle.sync` are not
  changed.
- `library-write-file.ts` imports no package and no built-in, and uses no timer, clock, console, disk or global
  `process`. `library-main.ts` gives it `node:fs`. `removeFlush(fs)` type-checks with the `node:fs` module as `fs`,
  without a cast.

Files in the work folder are then not flushed to disk. A power cut during a run can leave a broken budget copy, which is
removed and downloaded again on the next run (ADR 0015) [L]. If the library starts to write another way, for example with
`writeFileSync` and `flush` or with `FileHandle.sync`, B11 and B14 fail, and the implementation stops and asks.

**What the program may read.** `readable` is the directory `src/actual-sync` and the directory `node_modules` of this
repository, and nothing else. Both hold only public code. No symbolic link in them may lead out of them, because the
permission model follows links. If the library does not work within these limits, the implementation stops and asks the
owner; no limit is loosened.

**The client** (T058). `createActualClient(options)` is `createLibraryClient(options, libraryStarter(actualLibraryProgram()))`.
`actualLibraryProgram` takes the directory of `create-client.ts` from its own module address (`import.meta.url`), not
from `options.repoDir`, so a wrong `repoDir` in the config can never widen what the library may read. `repoDir` is used
only by the work folder (§Work folder). The program is:

- `entry`: `library-main.ts` in that directory;
- `readable`: that directory, and `node_modules` two levels above it, in this order.

Each path is absolute and normalised: no `.` or `..` segment and no trailing `/`. Symbolic links in them are not
resolved, because `create-client.ts` may not use `node:fs`. When the repository's path contains a `*`, `libraryStarter`
throws `RangeError` (§Library process, Paths), so `createActualClient` does too.

**The dependency** (T058). `@actual-app/api` is added to `dependencies` at exactly version 26.12.0, the release that
the facts on the library were read against [V] (fact `actual.release.latest`). No other direct dependency is added, and
the supply-chain settings in `pnpm-workspace.yaml` are not changed: no package gets permission for an install script,
and no age or trust rule gets an exception. If the install fails under those settings, the implementation stops and asks
the owner. An upgrade of the library is its own task, which re-checks the facts first.

**The replaced `fetch`.** The library follows redirects to any host and still sends the API key [V] (fact
`actual.api.redirects`). So the replacement:

- refuses a request whose address has another origin (scheme, host and port) than `serverUrl`, before anything is sent;
- sends every other request on unchanged, but always with `redirect: "manual"`, also when the caller asks for something
  else;
- refuses an answer with status 301, 302, 303, 307 or 308, also when it leads to the same origin. Its target gets no
  request. An answer whose `type` is `"opaqueredirect"` is refused in the same way, whatever its status.

Origins are compared by scheme, host and port of the address itself, not by its `origin` property, because a `blob:`
address has the origin of the address inside it [L]. So a `blob:` address is always refused as an address, also when the
address inside it is the server's.

Refusing means that the promise is rejected with a `TypeError` with a fixed text: no address, header or status.

**Opening.** `open` does these steps in order. The first one that fails gives the result, and no later step is done.

1. Load the library. A failure gives `failed`, whatever its `code`.
2. `init` with `serverUrl` as `serverURL`, the API key as `sessionToken`, `dataDir` and `verbose: false`. There is no
   `password` here.
3. `downloadBudget` with the budget id. When an encryption password is configured, it goes along as `password`;
   otherwise there is no second argument. An encrypted budget then gives `password-required`. A password for a budget
   without encryption is ignored [V] (fact `actual.api.open_methods`).
4. `getBudgets`, to find the library's own id of the downloaded budget: the `id` of the one item whose `groupId` is the
   budget id and whose `id` is a non-empty string [L] (fact `actual.api.budget_list`). Other items are skipped. An
   answer that is not a list, an item that is not an object, and no or more than one such item give `invalid-response`.
   The library lists the budgets on disk first and then the server's files, without merging them, so the downloaded
   budget is also listed a second time, as the server's item without `id` [L]. When the server's list cannot be fetched,
   only the budgets on disk are listed and `getBudgets` does not reject [L] (same fact).
5. `loadBudget` with that id. `downloadBudget` does not check whether the downloaded file could be opened [V], and
   probably succeeds without an open budget when it could not [L]. `loadBudget` does fail then, with the reason [V] (same
   fact): a file that does not fit the library's version gives `incompatible`.
6. `sync`. `downloadBudget` already syncs [V] (same fact), so this is a second time, on purpose: it succeeds only when a
   budget is open and in step with the server. Without that, entries from an earlier push could be missing, and the run
   would create them again.
7. `getServerVersion`. `serverVersion` is the `version` in the answer when that is a string. Otherwise, also when this
   step fails, it is null and `open` still succeeds. Versions are never compared.

`loadBudget` with the id of a budget that is already open does nothing and does not sync [L] (fact
`actual.api.budget_list`), so step 5 changes nothing after a download that opened the budget.

**Before `open`.** Any call but `open`, made before `open` has succeeded, gives `failed` and calls nothing in the library.
The same holds after `open` has failed. The client never sends such a call (§Library process, Calls out of order), so this
only guards the program's own side.

**Reading.** `accounts` and `entries` pass the library's values on as they are, without converting or filling in any.
The app then checks them ("Checking answers"), so a missing field, an amount that is not a safe integer or a wrong
date gives `invalid-response`.

| Field | From the library |
|---|---|
| `actualAccountId`, `closed` | `id`, `closed` |
| `actualId`, `amount`, `date`, `cleared`, `reconciled` | `id` and the fields of the same name |
| `importedId` | `imported_id`; null when it is null or missing |
| `split` | `is_parent` |
| `transfer` | false when `transfer_id` is null or missing, true when it is a non-empty string |

These also give `invalid-response`: an answer that is not a list, an item that is not an object, any other
`transfer_id`, and an item with `is_child` true, because a split is given once, as its parent. The order of the list is
kept, and the parts of a split are not read.

**Writing.**

- `create` calls `addTransactions` once, with the whole list in the same order, and with `learnCategories` and
  `runTransfers` false. This method does not match new entries to existing ones [V] (fact
  `actual.api.import_matching`). Each item has exactly the fields of `NewTransaction`. An empty list gives `ok` without
  a call to the library. The library trims `payee_name` and uses an existing payee with the same name in any case, which
  keeps its own spelling [V] (fact `actual.api.payee_name`). The app passes the text on as it is and never compares it.
- `update` calls `updateTransaction` with `actualId` and exactly the fields in `changes`. `remove` calls
  `deleteTransaction` with `actualId`.
- The returned values are not used. If the entry is gone, for example because the user has just deleted it, the call
  succeeds, and the read-back shows a difference.

**Sync.** The library also sends changes by itself, and a failure of that does not reach the caller [V] (fact
`actual.api.sync_behaviour`). So `sync` calls the library's `sync`, and gives `ok` only when that succeeds.

**Errors.** Each call works in the same way. When the library throws or rejects, the kind is, by the first rule that
applies:

1. The replaced `fetch` has refused something in this process: `redirected` when the first refusal was a redirect,
   `failed` when it was an address. The library itself would report this as no contact.
2. The error's `code` is in this table [V] (fact `actual.api.error_codes`):

   | `code` | Kind |
   |---|---|
   | `network-failure`, `network` | `unreachable` |
   | `token-expired`, `unauthorized` | `unauthorized` |
   | `budget-not-found` | `budget-not-found` |
   | `missing-key` | `password-required` |
   | `decrypt-failure` | `wrong-password` |
   | `out-of-sync-migrations` | `incompatible` |

3. Anything else: `failed`.

Nothing else of an error is read, kept or sent. A call that succeeds stays successful, also after a refusal.

These rules apply only when the library throws or rejects. An answer of the wrong form, without an error, gives
`invalid-response` ("Opening", "Reading" and "Checking answers"), also after a refusal (T058).

**Limits.** The replaced `fetch` protects against a mistake or a hostile redirect, not against a compromised library,
which can reach the network in other ways. While the encryption password is checked, the library reports every failure
as `network`, so `unreachable` can then hide another cause [L].

**Check by hand.** Automated tests never use a real server. T062, which adds the push command's entry file, includes one
check by hand, before first use: a local test server, an invented budget and an API key for that budget only. Actual's
server package does not become a dependency. The steps are in `src/push-command/SPEC.md` §Check by hand. The check
covers:

- a preview, a push with creates, updates and deletes, and a second push that changes nothing, also seen in Actual's
  own app. This is also the first successful `open` with the real library, which no automated test covers;
- very long record ids that come back unchanged after a sync to the server;
- an encrypted budget with the right, a wrong and no password, and a budget without encryption with a password set;
- a server certificate from a private authority that only the operating system trusts.

## Acceptance criteria

### Push (T047, amended in T048)

- [ ] P1 `resolvePushTargets` returns a target for each account whose `actual.account_id` is an open Actual
      account, with `start_date` copied. It returns an issue `unmapped`, `not-found` or `closed` for every
      other account. Each account appears exactly once, in input order, and one account's issue does not
      affect the others.
- [ ] P2 A pending record without an entry is created with its `transactionDate` and `cleared: false`. A
      booked one is created with its `bookingDate` and `cleared: true`. `importedId` is the record id,
      `amount` is the same integer, `payeeName` is the description (null for `""`), and the create object has
      no other keys.
- [ ] P3 When a pending record with an entry becomes booked, the plan has one update of that entry and no
      create. `changes` holds exactly the fields among date, amount and cleared that differ.
- [ ] P4 An entry that the user has re-dated, re-priced or marked cleared or uncleared, and that is not
      reconciled, split or a transfer, is updated back to the record's values (transfers: P15).
- [ ] P5 A `vanished` record with one entry that is not reconciled, split or a transfer gives one delete, and
      its id is not in `pushedAfter`. If the same record is later `pending` or `booked`, it is created again.
- [ ] P6 A reconciled or split entry that differs from its record, or whose record is `vanished`, gives no
      operation and one `kept` item, `locked` or `split` (`locked` when both apply). When nothing differs,
      it is not in `kept`.
- [ ] P7 A pending or booked record on or after the start date, whose id is in `pushed` but which has no
      entry, gives no create and one `kept` item `deleted`. Its id stays in `pushedAfter`.
- [ ] P8 Several entries with the same record's id give no operation and one `kept` item `duplicate`.
- [ ] P9 A record without an entry and dated before `startDate` gives nothing; one dated exactly on
      `startDate` is created. A pending record from before the start date is created once it is booked on or
      after it. A record before `startDate` that has an entry is still updated or deleted.
- [ ] P10 Entries whose `importedId` is null or matches no given record never appear in the plan, also when
      their amount and date equal a record's. Ids in `pushed` without a given record stay in `pushedAfter`.
- [ ] P11 Each `PushError` kind is returned for its case with the right `index` (null for the target's
      date), and an error gives no plan. No error holds a record id, amount or description.
- [ ] P12 `actualBalance` returns the sum of the cleared or reconciled entries and the sum of the others. A
      split entry counts once, and an empty list gives zero for both.
- [ ] P13 The functions do no I/O and do not change their inputs. `index.ts` exports exactly the names in
      §Push, §Connection and, once implemented, §Work folder (K1) and §Library calls (B15). The boundary test sees no
      import outside the allowed list in `CLAUDE.md`.
- [ ] P14 Every synthetic example below passes as a test; every fixture carries `"_synthetic": true`.
- [ ] P15 A transfer entry that is neither reconciled nor split gives no operation and one `kept` item
      `transfer` when its record is `vanished` or has another amount, also when date or cleared differ too.
      When only date or cleared differ, it is updated as usual. When nothing differs, it is not in `kept`. A
      transfer that is also reconciled or split follows P6 (`locked`, then `split`).

### Connection (T049, amended in T050)

Tests use a fake `ActualClient` that keeps synthetic entries in memory and records its calls.

- [ ] C1 `index.ts` exports exactly the names in §Push and §Connection, with `runPush` as the only runtime
      export of §Connection. No source file of the module imports a package or a `node:` built-in, or uses the
      network, disk, a timer, a clock or the console. (K1 and B15 widen both points for the work folder and the library
      calls, and L1 and M1 the second one for the files of the library process.)
- [ ] C2 A push of one account with creates, updates and deletes calls, in this order: `open`, `accounts`,
      `entries`, one `create` with the plan's whole list, each `update`, each `remove`, `sync`, `entries`,
      `close`. An empty list gives no call. A second account starts only after the first one's read-back.
- [ ] C3 When no account has `config.actual`, also for an empty list of accounts, no client call is made and
      every account has the issue `unmapped`.
- [ ] C4 Every input account appears exactly once in `issues` or `accounts`, each in input order. Issues do
      not stop other accounts, and no call names an Actual account that is not a target. When accounts are
      mapped but none is a target, the calls are `open`, `accounts` and `close`, and `stopped` is null.
- [ ] C5 Preview calls only `open`, `accounts`, `entries` (once per target) and `close`. Each valid account
      within the delete limit is `planned`, with the counts and `kept` that a push would have had.
- [ ] C6 An account whose data gives a `PushError` is `invalid` with that error. It gets no write or `sync`
      call, and the other accounts are handled as usual.
- [ ] C7 With `maxDeletes` 2, a plan with 2 deletes is carried out. One with 3 gives `too-many-deletes` with
      the plan's counts and no write or `sync` call, in both modes, and the next account is handled. With 0,
      any delete gives it.
- [ ] C8 For each of `open`, `accounts`, `entries`, `create`, `update`, `remove`, `sync` and the read-back, an
      error result stops the run: `stopped` holds the step, the account (null for the first two) and the kind.
      No further call but `close` is made. The current and later accounts are `not-done`, and earlier
      outcomes stay. After a stop in `open` or `accounts`, accounts without `config.actual` have the issue
      `unmapped` and all others are `not-done`.
- [ ] C9 A client call that throws or rejects gives `unexpected` and otherwise behaves as C8. An exception
      while planning or adding up, for example a balance outside the safe range, does the same.
- [ ] C10 `close` is called exactly once after every `open`, also when `open` fails. If `close` fails or
      throws, `closeError` is set, and `stopped` and all outcomes are the same as with a working `close`.
- [ ] C11 A `done` account has the plan's `counts` and `kept`, and the balance of the entries from the
      read-back. When the read-back matches the plan, `pushed` is the plan's `pushedAfter` and `differences`
      is 0.
- [ ] C12 When a created entry is missing at read-back, its id is not in `pushed`, `differences` counts it, and
      the next run creates it. When a rule in the fake changes the amount of a created entry, its id is in
      `pushed` and `differences` is 1.
- [ ] C13 A target with an empty plan is `done` after one `entries` call, with no write or `sync` call. Its
      balance comes from that read and `differences` is 0.
- [ ] C14 `log` gets one entry per client call, in call order, with the step, account, count and error from
      §Logging and privacy, and no other key. An exception from `log` does not change the result.
- [ ] C15 With distinctive markers in record ids, descriptions, entry ids, Actual account ids and exception
      texts, no marker appears in a log entry, `stopped`, `closeError` or `issues`. `serverVersion` is
      returned for `"26.12.0"`, and is null for text with a space or line break, for 33 characters and for "".
- [ ] C16 `maxDeletes` −1, 1.5 and NaN, a `mode` other than the two (for example `"Push"`, `""` or
      undefined), and two accounts with the same `config.id`, each reject with `RangeError` and no client
      call, also when no account is mapped. The message holds no id and not the given mode. No other input
      of the declared types makes `runPush` reject, and no input is changed.
- [ ] C17 Every Connection example below passes as a test; every fixture carries `"_synthetic": true`.

### The client: work folder (T051, amended in T052)

Tests use real temporary directories, run as an ordinary user (not root), and contain invented files only.
"Nothing changed" means that the names, contents and modes in the work directory are the same as before.

- [ ] K1 `index.ts` also exports `openWorkFolder` and the types `WorkFolder`, `WorkFolderError`,
      `WorkFolderOptions` and `WorkFolderResult`, and nothing else new. The work folder is in one source file,
      `work-folder.ts`. Only that file may import `node:fs`, `node:path`, `node:crypto` and `node:sqlite`, and only
      these. It too imports no package and uses no network, timer, clock or console. C1 stands for all others,
      apart from L1, M1 and B15.
- [ ] K2 For an empty work directory with mode 0700, the result is a new, empty directory directly in it, with
      mode 0700, a name that matches `^actual-run-[0-9a-f]{32}$` and its absolute path in `path`. The work
      directory then also holds `actual-lock`, an empty regular file with mode 0600, and nothing else. A run
      after `remove` gets another name.
- [ ] K3 Each of these gives `work-folder`, and nothing is created or changed: `workDir` `""`, relative, with a
      `..` segment, with a NUL character, missing, a regular file, or a symbolic link to nothing; `repoDir`
      relative or missing.
- [ ] K4 A work directory that is the repository's directory, or below it, gives `work-folder` with nothing
      changed, also when it is reached through a symbolic link. One next to it, whose name only starts with the
      repository's name, is accepted. A symbolic link to a valid directory is accepted, and `path` is then below
      the resolved directory.
- [ ] K5 With the modes 0701, 0704, 0710, 0740, 0750, 0755, 0770 and 0777, the result is `work-folder` with
      nothing changed. The app never changes the mode of the work directory.
- [ ] K6 While a folder is open, another `openWorkFolder` gives `busy`, both in the same process and in another
      one. It changes nothing, and the first folder keeps its files. After it, the lock still holds against a
      third attempt from another process. After `remove` of the first folder, opening succeeds.
- [ ] K7 When a process with an open folder that holds files is killed with SIGKILL, the next `openWorkFolder`
      succeeds, and the old folder is gone.
- [ ] K8 Several leftover folders with nested files and directories are all deleted. A symbolic link inside one,
      to a file or directory elsewhere, does not change its target. Untouched are: names that nearly match (31 or
      33 digits, an upper-case digit, another prefix), and a regular file or a symbolic link to a directory whose
      name does match.
- [ ] K9 With two leftovers, of which one cannot be deleted because it holds a directory without write access
      with a file in it, the result is `cleanup-failed`. The other leftover is gone, no new folder exists and the
      lock is free. Of the first one, only that directory, its file and the directories above it are left: items
      beside it are gone, whether their names sort before or after it. No mode of what is left has changed. After
      access is restored, the next call succeeds and the leftover is gone.
- [ ] K10 When `actual-lock` is a directory, a symbolic link (to an empty file, or to nothing), a named pipe or a
      text file that is not a database, the result is `work-folder`. It comes without waiting, the item and the
      link's target are unchanged, and no leftover is deleted.
- [ ] K11 `remove` deletes the folder with nested content and gives `ok`, and only `actual-lock` is left of what
      the app created. It also gives `ok` when the folder was already gone. When the folder holds a symbolic link,
      or was replaced by one, the link is deleted and its target is unchanged. A second call gives `ok` and changes
      nothing, also when a new folder has been opened or one was made at the old path.
- [ ] K12 When an item in the folder cannot be deleted, `remove` gives `cleanup-failed` and frees the lock. Only
      that item and the directories above it are left, as in K9. A second call gives the same, also after access
      has been restored. `openWorkFolder` gives `cleanup-failed` as long as the folder cannot be deleted, and
      succeeds once it can.
- [ ] K13 Both functions return their result directly, not as a promise. `remove`, called in a process's `exit`
      handler, deletes the folder. With a distinctive marker in all paths and file contents, no failing result
      holds more than `ok` and `error`, and no marker appears on the standard output or the standard error.
- [ ] K14 Every Work folder example below passes as a test.
- [ ] K15 In a process that keeps only `path` and no reference to the `WorkFolder`, a forced garbage collection
      does not release the lock: another `openWorkFolder` still gives `busy`, in the same process and in another
      one, and the folder keeps its files. After that process has ended, opening succeeds and the folder is gone.
- [ ] K16 When several processes open the same work directory at the same moment, without a lock file at the start,
      each gets `ok` or `busy`, never another error. While one has its folder open, no other gets `ok`. After all
      have ended, opening succeeds. When the lock file turns up between the check and the creation, the result is
      `ok` if the lock is free, `busy` if it is held, and `work-folder` if the item is not a regular file.

### The client: library process (T053, amended in T054 to T056)

Tests use real temporary work directories. "A stand-in" is a small program that calls `serveLibrary` with invented
data, or that misbehaves on purpose, started by `libraryStarter`. "A fake process" is a `StartLibrary` in memory,
with fake timers. No test uses the library, the internet or a real key.

- [ ] L1 `index.ts` exports no new name (B15 widens this), and `ActualClientErrorKind` also has `redirected`. The code is in the four
      files named in §Library process. Among the module's source files, only `library-process.ts` imports
      `node:child_process`, and that is its only built-in; the other three import no built-in (M1 adds one). Only
      `library-client.ts` uses a timer, and only `library-process.ts` and `library-serve.ts` use the global `process`.
      No file imports a package or uses the network, a clock or the console.
- [ ] L2 `createLibraryClient` opens and starts nothing. `open` then opens the work folder, starts exactly one process
      with that folder and sends one `open` message, with the options and the folder as `dataDir`. When the work folder
      gives `work-folder`, `busy` or `cleanup-failed`, `open` gives the same kind and no process is started.
      `stepTimeoutMs` 0, −1, 1.5, NaN and 2147483648 throw `RangeError`, with no option value in the message.
- [ ] L3 With a stand-in, each of the seven calls reaches the function with the same name, with equal arguments, and
      gives its value. Every kind in `LibraryErrorKind` is passed on for each call. After such an error from a call
      other than `open`, the next call works.
- [ ] L4 Each of these messages during a call gives `invalid-response` and ends the process, and every later call but
      `close` gives `failed`: not an object, a missing or extra key, another `id`, an unknown error kind or one of
      `timeout`, `busy`, `work-folder` and `cleanup-failed`, and for each call a value that breaks one rule of the
      table in "Checking answers". The same holds for an amount of 1.5 or 2^53, and the date `2026-02-30`. A message
      while no call is in progress ends the process, and the next call gives `failed`.
- [ ] L5 For each of the seven calls, a process that does not answer gives `timeout` when the limit has passed and not
      before, and is ended. An answer just before the limit is used; one after it is ignored. With real processes this
      also holds for a stand-in in an endless synchronous loop. Every later call but `close` gives `failed`.
- [ ] L6 When the process ends during a call (a normal exit, an exception, SIGKILL), the call gives `failed` without
      waiting for the limit. So does `open` when the program file does not exist or the process cannot be started.
      When it ends between two calls, the next one gives `failed`. `close` then still removes the folder.
- [ ] L7 Every case in "Calls out of order" gives `failed` and sends no message. A call in progress at that moment
      still gives its own answer.
- [ ] L8 `close` ends the process, removes the folder only after the process is gone, and gives the result of
      `remove`: `ok`, or `cleanup-failed` when an item cannot be deleted. This holds after a successful run, a failed
      `open`, a `timeout` and a wrong message, and for a stand-in that keeps writing files in the folder and ignores
      SIGTERM. Only `actual-lock` is then left in the work directory, and the process no longer exists.
- [ ] L9 `close` during any other call gives that call `failed` first and then ends as in L8. Two calls of `close`
      give the same result, and the process is ended and the folder removed once. Before `open`, or when the work
      folder could not be opened, `close` gives `ok` and changes nothing, and `open` after it gives `failed`.
- [ ] L10 With a fake process that does not go away, `close` gives `timeout` at the limit. The folder is still there
      and `openWorkFolder` gives `busy`. When the process goes away later, the folder is removed and the lock is free.
- [ ] L11 A stand-in reports what it was given. Its arguments and Node.js options hold no API key, password, budget id
      or server address, and its environment is empty, also when the app's own environment has distinctive markers and
      `NODE_OPTIONS`, `NODE_TLS_REJECT_UNAUTHORIZED`, `NODE_EXTRA_CA_CERTS` and `NODE_V8_COVERAGE` are set there. Its
      working directory is the work folder. Only the `open` message holds the key or the password.
- [ ] L12 A stand-in can read and write in the work folder, read a file in `readable` and load the module's own
      files. It is refused: reading a file elsewhere, such as one next to the work folder; writing anywhere else,
      also in `readable`; starting a process; and starting a worker thread. `--use-system-ca` is among its options.
- [ ] L13 A stand-in that prints markers on both outputs, throws errors with markers, and rejects with them, leaves no
      marker in the app's output or in any result. A failing result holds only `ok` and `error`. Inspecting the client
      object shows no option value.
- [ ] L14 When the app's process is killed with SIGKILL, an idle stand-in and one that waits in a call both end by
      themselves, and the next `openWorkFolder` succeeds and leaves only its own folder. A program that has closed its
      client ends by itself, with nothing left that keeps it running.
- [ ] L15 The Library process examples below pass as tests, with `runPush` and a stand-in that keeps synthetic entries
      in memory; every fixture carries `"_synthetic": true`.
- [ ] L16 When the real path of the work directory contains a `*`, also when `workDir` is a symbolic link without one,
      `open` gives `work-folder`, no process is started, only `actual-lock` is left in the work directory, the lock is
      free, and `close` gives `ok`. A link with a `*` to a directory without one works. `libraryStarter` throws
      `RangeError` for an `entry`, and for any one path in `readable`, that is empty, relative or contains a `*`. The
      message holds no path.

### The client: message channel (T055, amended in T056)

Tests as for the library process. L1 to L16 also hold with the new channel.

- [ ] M1 The process has no built-in message channel: in a stand-in, `process.send` is undefined, and of its open file
      descriptors only 0 (the standard input) and 3 are sockets or pipes to the app. `library-serve.ts` imports
      `node:net`, used only for descriptor 3, and no other built-in. No file and no exported name is added, apart from
      `MAX_MESSAGE_LENGTH` in `library-messages.ts`, which is 16777216.
- [ ] M2 Each of these lines from a real stand-in during a call gives `invalid-response` and ends the process, and
      `close` then gives `ok` and removes the folder: a text that is not JSON, an empty line, half a message, a right
      answer with a byte in a text that is not valid UTF-8, and a line that is too long and never ends. Between two
      calls, such a line ends the process, and the next call gives `failed`. The app has no uncaught exception or
      unhandled rejection, and a marker in the line is in no output or result.
- [ ] M3 An answer arrives unchanged when it is sent in pieces of any size, also when a piece ends inside a character,
      and when its texts hold line feeds, quotes, U+2028 and characters outside the basic plane. An answer of exactly
      `MAX_MESSAGE_LENGTH` is used; one that is one longer is broken. A right answer without its line feed gives
      `timeout` at the limit. Two lines at once during a call: the first is the answer, the second ends the process.
- [ ] M4 When a stand-in closes file descriptor 3 but keeps running, the app ends it, and the call in progress gives
      `failed` without waiting for the limit; between two calls, the next call gives `failed`. An answer that was sent
      whole just before the closing is used, and one without its line feed is not. When a stand-in closes its standard
      input but keeps running, it can still answer the call in progress; the next call gives `failed` without waiting
      for the limit, and the process is ended. In all these cases nothing is thrown, and `close` works as in L8.
- [ ] M5 In an app with a heap limit of 1024 MB (`--max-old-space-size`), a line of exactly `MAX_MESSAGE_LENGTH` that
      is valid JSON and holds only nested empty lists gives `invalid-response`. The app keeps running, and `close` gives
      `ok` and removes the folder.
- [ ] M6 (T062) A right answer of exactly `MAX_MESSAGE_LENGTH`, with only ASCII characters, reaches `libraryStarter` in
      pieces of one byte each. The process and its pipes are replaced in memory, because a real pipe joins small pieces.
      Until the line feed arrives, the memory in use (`heapUsed` plus `arrayBuffers`) never grows by more than 128 MB,
      and `onMessage` then gets the answer once, unchanged. With one more character in the line, `onMessage` gets
      `undefined` once.
- [ ] M7 (T062) A right answer after a byte order mark (the bytes EF BB BF), whole or cut inside the mark, gives
      `invalid-response` during a call and ends the process. The character U+FEFF inside a text of a right answer arrives
      unchanged, also as the first character of that text and at the start of a piece.

### The client: library calls (T055, amended in T057 and T058)

"The stand-in library" is an `ActualLibrary` in memory with invented data, which records its calls. Tests of reading and
writing go through the app's check of the answers. No test uses the internet, a real key or Actual's server package.

T057 implements B1 to B9, B12 and B13, without the real library. L1 to L16 and M1 to M5 still hold.

- [ ] B1 The code of T057 is in `library-fetch.ts` and `library-calls.ts`. They export exactly the names in §Library
      calls, and `index.ts` exports no new name. They import no package and no built-in, and use no timer, clock,
      console, disk or global `process`. `library-fetch.ts` calls only the `realFetch` that it is given, and
      `library-calls.ts` uses no network itself.
- [ ] B2 With a server on localhost, `guardFetch` passes a request to the server's origin on with the same method,
      headers and body, and gives its answer back, also for statuses 200, 304, 400 and 500. A request to another host,
      port or scheme, or to a `data:` address, is refused before anything is sent. All this holds for an address given
      as a text, a `URL` and a `Request`.
- [ ] B3 Answers with 301, 302, 303, 307 and 308 are refused, for GET and POST, to another origin and to the same one,
      and also when the caller sets `redirect: "follow"`. The target gets no request. A refusal is a `TypeError` whose
      text holds no marker from the address or headers. `refused` gives null, `"redirect"` or `"address"`, and keeps the
      first one.
- [ ] B4 `open` calls, in this order: `load`, `init`, `downloadBudget`, `getBudgets`, `loadBudget`, `sync` and
      `getServerVersion`, each once and with exactly the arguments in "Opening", with and without an encryption password.
      `loadBudget` gets the `id` of the item with the right `groupId`, also when the list has other budgets before and
      after it, and an item with the same `groupId` but no `id`. `serverVersion` is the `version` that the library gives.
      It is null, and `open` still succeeds, when `getServerVersion` throws, rejects, or gives `{error: "no-server"}`,
      null or a version that is not a string.
- [ ] B5 When `init`, `downloadBudget`, `getBudgets`, `loadBudget` or `sync` fails during `open`, the result is the kind of
      that error, and no later step is called. `loadBudget` with the code `out-of-sync-migrations` gives `incompatible`,
      also when `downloadBudget` has succeeded. When `load` fails, the result is `failed`, also with a `code` in the table.
      These answers of `getBudgets` give `invalid-response` and no later step: null, an object, a list with null in it, an
      empty list, a list with only other budgets, one where the `id` is missing, `""` or a number, and one with two
      matching items.
- [ ] B6 For each of the seven calls, every `code` in the table gives its kind, also when the library throws instead of
      rejecting. An unknown code, a code that is not a string, an error without a code, and a rejection with undefined,
      null or a text give `failed`. With markers in the message, the code and other fields of the error, no marker is in
      a result.
- [ ] B7 After a refused redirect, a call that fails gives `redirected`, whatever its code, and after a refused address
      it gives `failed`. A call that succeeds after a refusal gives its value.
- [ ] B8 `accounts` and `entries` give the table in "Reading", in the library's order: open and closed accounts, entries
      with and without `imported_id`, reconciled ones, one side of a transfer, and a split with its parts, which is given
      once with the full amount. `entries` calls `getTransactions` with the account id and without dates. Further fields
      in the library's answer change nothing.
- [ ] B9 Each of these gives `invalid-response`: an answer that is not a list, an item that is not an object, an item
      without one of the fields `id`, `closed`, `amount`, `date`, `cleared`, `reconciled` or `is_parent`, one of these
      with a wrong type (for example `cleared` 1), an amount of 0.5 or NaN, the date `2026-02-30`, an `imported_id` that
      is a number, a `transfer_id` that is `""` or a number, and an item with `is_child` true.
- [ ] B12 `create` calls `addTransactions` once, with the options in "Writing" and items with exactly the fields of
      `NewTransaction`; `payee_name` is absent when `payeeName` is null. An empty list gives `ok` without a call.
      `update` sends exactly the fields in `changes`, and `remove` only the id. Each gives null, whatever the library
      returns, also an empty list. `sync` gives `ok` only after the library's `sync` has succeeded.
- [ ] B13 Every Library calls example below passes as a test; every fixture carries `"_synthetic": true`.

T058 implements B10, B11, B14, B15, B16 and B17 (B17 and the changes to B11, B14 and B15 after ADR 0018). B10, B11 and
B14 are the only tests with the real library. If one of them cannot be built or fails because of the library, the
implementation stops and asks. B1 to B9, B12, B13, L1 to L16 and M1 to M5 still hold. The tests with the real library,
and B17's test under the limits, run in `pnpm test`, `pnpm check` and CI, like every other test, each with its own
generous time limit. Their work directories are temporary directories outside the repository. A test program for B11,
B14 or B17 is started with `libraryStarter`, with the `readable` of `actualLibraryProgram()` plus the test program's own
directory and nothing else. A test program for B11 or B14 calls `removeFlush` with `node:fs` before it loads the library,
as `library-main.ts` does, and changes nothing else in `fs`. Data that a test creates carries `"_synthetic": true` where
it has a place for it.

Where these tests cannot run: the development sandbox of an AI session denies reading `*.sqlite` files, so B11 and B14
fail there [L, tried 2026-12-21]. The implementer then asks the owner to run those test files outside the sandbox, and
changes no test or setting for it. `pnpm test:prove` links `node_modules` in its copy to a path outside `readable`, so
B10, B11 and B14 are expected to show as not proven there [L]; `readable` is never widened for it.

- [ ] B10 The real library runs through `createActualClient`, within all limits of §Library process, against small
      servers on localhost. A server that refuses the key, with status 401 and the body
      `{"status": "error", "reason": "unauthorized"}`, gives `unauthorized`. One that redirects every request gives
      `redirected`, and the second server gets no request at all. A closed port gives `unreachable`. After `close`, only
      `actual-lock` is left in the work directory. The first two also show that the library uses the replaced `fetch`
      and that its native code loads.
- [ ] B11 The real library runs within the same limits on an invented budget that a test program creates in the work
      folder, without a server. In the library that `libraryCalls` gets, only `init`, `downloadBudget`, `getBudgets` and
      `sync` are replaced, because they need a server. `open` gives `ok`, and loading the budget that is already open
      changes nothing in what is read. `libraryCalls` creates entries with and without a payee, reads them back with the
      same date, amount, cleared status and `imported_id`, changes each of the three fields alone and together, and
      deletes one. It reads a closed account, a split, a transfer and a reconciled entry as in "Reading". An `imported_id`
      of 2000 characters with quotes, line feeds and letters outside ASCII comes back unchanged. Entries dated
      2005-01-03 and 2035-01-03 are read too. Creating an entry equal to a hand-typed one gives two entries.
- [ ] B14 The real library runs through `createActualClient`, within the same limits, against a server on localhost that
      accepts the key, lists one invented budget and hands out its file. A test program has made that file with the
      library, without a server. When its list of migrations does not fit the library, for example because of an unknown
      one that is older than the library's cutoff, `open` gives `incompatible`. The same file without that change does not
      give `incompatible` or `invalid-response`. After `close`, only `actual-lock` is left in the work directory. The
      test's zip of the budget file is written by a test helper, uncompressed, with the checksum from `node:zlib`; no
      package is added for it.
- [ ] B15 `index.ts` also exports `createActualClient` and the type `ActualClientOptions`, and nothing else new. The code
      is in the five files named in §Library calls; `create-client.ts` exports exactly `createActualClient` and
      `actualLibraryProgram`, `library-write-file.ts` exactly `FilePromises`, `withoutFlush` and `removeFlush`, and
      `library-main.ts` exports nothing. Only `library-main.ts` names `@actual-app/api`, no file imports
      `library-main.ts`, and loading `index.ts` loads neither. Only `library-main.ts` imports `library-write-file.ts`. Of
      these files, only `create-client.ts` and `library-main.ts` import built-ins: `create-client.ts` only `node:path`,
      `node:url` and `node:module`, and `library-main.ts` only `node:module` and `node:fs`. `actualLibraryProgram()`
      gives as `entry` the file `library-main.ts` of the module, and as `readable` exactly the module's directory and
      the repository's `node_modules`, in this order, absolute and normalised as in "The client". Every symbolic link in
      the two directories leads to a place in them. `package.json` has `@actual-app/api` at exactly `26.12.0` in
      `dependencies` and no other new dependency. `pnpm-workspace.yaml` still has `minimumReleaseAge` of at least
      10080, `minimumReleaseAgeStrict: true`, `strictDepBuilds: true` and `allowBuilds: {}`.
- [ ] B16 With the stand-in library and a recorded `fetch`: a `blob:` address that holds the server's address, given as a
      text, a `URL` and a `Request`, is refused as `"address"` before anything is sent. An answer whose `type` is
      `"opaqueredirect"`, with status 0 and with status 200, is refused as `"redirect"`, also when the caller sets
      `redirect: "follow"`. Each of `accounts`, `entries`, `create`, `update`, `remove` and `sync`, made before `open`
      and after an `open` that failed, gives `failed` and calls nothing in the library. After a refused redirect, a
      `getBudgets` answer that is not a list, an `accounts` answer of null and an `entries` answer with an amount of 0.5
      each give `invalid-response`, not `redirected`. The examples W15 to W17 pass as tests.
- [ ] B17 (after ADR 0018) With a recorded `writeFile`: `withoutFlush` passes on file, data and every other argument
      unchanged, in the same number; leaves `flush` out when it is `true`, `false` or `undefined`, together with other
      options such as `encoding`, `mode` and `signal`, which are kept; passes an options text and an object without
      `flush` on as they are; never changes the caller's object; and gives back the same promise, also a rejected one.
      `removeFlush` replaces only `fs.promises.writeFile`, on an object with other properties that stay the same. Under
      the limits of §Library process and without the library, a test program shows in the work folder: plain
      `fs.promises.writeFile` succeeds, with `flush: true` it is rejected with the code `ERR_ACCESS_DENIED`, and after
      `removeFlush` the same call with `flush: true` succeeds and the file holds the data. `library-main.ts` calls
      `removeFlush` before it imports `@actual-app/api`. The examples W18 to W20 pass as tests.

## Invariants

Property tests for Push. "Carrying out" a plan means applying its creates, updates and deletes to the list
of entries in a test helper, where each create gets a new `actualId` and is not reconciled, split or a transfer.

- Idempotent: after carrying out a plan, planning again with `pushedAfter` gives no creates, updates or
  deletes, and the same `kept` and `pushedAfter`.
- Interrupted: carry out any subset of a plan's operations, then plan again with the old `pushed` list and
  carry that plan out in full. The entries are then the same as after one full push (apart from
  `actualId`), and no record's id is on more than one entry unless it already was before the push.
- The plan does not depend on the order of `records`, `entries` or `pushed`.
- Each record id is in at most one of `creates`, `updates`, `deletes` and `kept`.
- No update or delete names an entry that is reconciled, split or not the app's own.
- No delete and no update with an amount names a transfer.
- A record that is missing from `records` never causes a delete.
- After carrying out a plan, every entry with a given record's id that is not in `kept` has the record's
  date, amount and cleared status.

Property tests for Connection, with the in-memory fake:

- Interrupted: let any one call fail, either before or after it has taken effect. Save `pushed` only for `done`
  accounts and run again without failures. The entries are then the same as after one undisturbed run (apart
  from `actualId`), and no record's id is on more than one entry unless it already was before the first run.
- Idempotent: after a run where every account is `done` with `differences` 0, the same run with the returned
  `pushed` lists makes no write or `sync` call.
- A preview never changes the fake's entries. Its counts equal those of a push made right after it.
- At most one client call is in progress at any time, and none follows `close`.
- Entries that are reconciled, split or not the app's own are the same before and after any run.

Property tests for the work folder, with generated content of the work directory:

- After a successful open, the only directory with the app's name pattern is the new one, and everything that is
  not a leftover is unchanged.
- For any sequence of opening, removing and leaving folders open, at most one folder is open at a time.

Property tests for the library process, with a fake process and any sequence of client calls, answers, wrong
messages, silence and exits:

- Every call gives exactly one result, never rejects, and does so no later than its time limit (the fake clock).
- At most one message is waiting for an answer, ids go up by 1 from 1, and no message follows `close`, a `timeout` or
  a wrong message.
- The folder is never removed while the process exists. Once `close` has been called and the process is gone, the
  folder is gone too.
- The API key and the encryption password are in no message but the first.
- For any bytes from the process, cut into any pieces, nothing throws in the app, and a right answer gives the same
  result however it is cut.

Property tests for the library calls, with the stand-in library and a recorded `fetch`:

- For any sequence of requests and answers, `guardFetch` calls the real `fetch` only with addresses of the server's
  origin and with `redirect: "manual"`.
- For any list of transactions from the library, `entries` gives either as many entries, with the same ids and amounts
  in the same order, or `invalid-response`. No value is corrected.
- For any error that the library throws, a result holds only `ok` and a `LibraryErrorKind`.
- Whatever the library answers or throws, `open` gives `ok` only after `loadBudget` and then `sync` have succeeded.
- After `create` with any list, the stand-in library has been given the same ids, dates, amounts and cleared statuses.
- For any arguments, `withoutFlush` calls the recorded `writeFile` exactly once, with the same file, data and number of
  arguments; an options object comes through equal to the input without `flush`, and the input is unchanged afterwards
  (T058, ADR 0018).

General:

- The API key is scoped to one budget [V] and never logged.
- The app never writes a balance, an opening balance or an adjustment entry.
- Loan accounts are off-budget in Actual; transfers to them need a category [L], which the user sets.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.

## Synthetic examples

Every example and fixture carries `"_synthetic": true`. Shared setup, unless stated: target `acc-001` →
`act-001`, `startDate` `2026-03-01`. Record `r1` has `transactionDate` 2026-03-10, amount −12000 and
description "GROCERY 1". When booked, its `bookingDate` is 2026-03-12. `e1` is the entry with `importedId`
`r1`, not reconciled, split or a transfer unless stated. Short ids stand in for the real record ids. Amounts are in øre.

| # | Record | Entries in Actual | `pushed` | Expected plan |
|---|---|---|---|---|
| X1 new pending | `r1` pending | none | none | create 03-10, −12000, "GROCERY 1", uncleared; `pushedAfter` `[r1]` |
| X2 new booked | `r1` booked | none | none | create 03-12, −12000, "GROCERY 1", cleared |
| X3 booking | `r1` booked, amount −12550 | `e1` 03-10, −12000, uncleared | `[r1]` | update `e1`: date 03-12, amount −12550, cleared true |
| X4 unchanged | `r1` booked | `e1` 03-12, −12000, cleared | `[r1]` | no operations, `kept` empty |
| X5 vanished | `r1` vanished | `e1` 03-10, −12000, uncleared | `[r1]` | delete `e1`; `pushedAfter` empty |
| X6 comes back | `r1` pending | none (after X5) | none | as X1 |
| X7 locked | `r1` booked, amount −12550 | `e1` 03-12, −12000, cleared, reconciled | `[r1]` | kept `r1` `locked` |
| X8 split | `r1` vanished | `e1` 03-10, −12000, uncleared, split | `[r1]` | kept `r1` `split`; `pushedAfter` `[r1]` |
| X9 user deleted | `r1` booked | none | `[r1]` | kept `r1` `deleted`; `pushedAfter` `[r1]` |
| X10 interrupted | `r1` booked | `e1` 03-12, −12000, cleared | none (not saved) | no operations; `pushedAfter` `[r1]` |
| X11 hand-typed | `r1` booked | one with `importedId` null, 03-12, −12000 | none | create as X2; the other entry is not mentioned |
| X12 start date | `r1` pending, `transactionDate` 2026-02-27 | none | none | empty plan; booked 2026-03-02 instead: create 03-02, cleared |
| X13 duplicate | `r1` vanished | two with `importedId` `r1` | `[r1]` | kept `r1` `duplicate` |
| X14 error | `r1` booked, `bookingDate` null | none | none | `missing-booking-date`, index 0 |
| X17 transfer booked | `r1` booked | `e1` 03-10, −12000, uncleared, transfer | `[r1]` | update `e1`: date 03-12, cleared true |
| X18 transfer, new amount | `r1` booked, amount −12550 | `e1` 03-10, −12000, uncleared, transfer | `[r1]` | no operations; kept `r1` `transfer` |
| X19 transfer vanished | `r1` vanished | `e1` 03-10, −12000, uncleared, transfer | `[r1]` | no operations; kept `r1` `transfer`; `pushedAfter` `[r1]` |

X15, accounts. Configured: `acc-001` → `act-001`, `acc-002` without `actual`, `acc-003` → `act-003`,
`acc-004` → `act-004`. Actual has `act-001` (open) and `act-003` (closed). Result: one target, `acc-001`.
Issues: `acc-002` `unmapped`, `acc-003` `closed`, `acc-004` `not-found`.

X16, balance. Entries: +1000000 cleared (starting balance), −12000 reconciled, −5000 uncleared. Result:
`cleared` 988000, `uncleared` −5000.

Connection examples. `acc-001` is mapped to `act-001` and `acc-002` to `act-002`, both open in Actual, with
`startDate` 2026-03-01. Mode is push and `maxDeletes` 10, unless stated. `r1` is the booked record from the
shared setup, with `pushed` empty. `act-001` holds one starting balance of +1000000, cleared, with `importedId`
null.

| # | Situation | Calls after `accounts` | Result |
|---|---|---|---|
| Y1 first push | `acc-001` with `r1` | `entries`, `create` (1 entry), `sync`, `entries`, `close` | `done`, counts 1/0/0, `pushed` `[r1]`, balance 988000 cleared and 0 uncleared, `differences` 0 |
| Y2 repeated | Y1 again with `pushed` `[r1]` | `entries`, `close` | `done`, counts 0/0/0, same `pushed` and balance |
| Y3 preview | as Y1, mode preview | `entries`, `close` | `planned`, counts 1/0/0, `kept` empty |
| Y4 sync fails | as Y1 with `acc-002` after it; `sync` gives `unreachable` | `entries`, `create`, `sync`, `close` | `stopped` at `sync`, `acc-001`, `unreachable`; both accounts `not-done` |
| Y5 after Y4 | `acc-001` alone; the entry did reach the server; `pushed` is still empty | `entries`, `close` | `done`, counts 0/0/0, `pushed` `[r1]` |
| Y6 bad data | `acc-001` has a booked record without a booking date; `acc-002` has no records or entries | `entries` for each, `close` | `acc-001` `invalid` with `missing-booking-date`, index 0; `acc-002` `done` with balance 0 and 0 |
| Y7 delete limit | `maxDeletes` 1; two vanished records with uncleared entries | `entries`, `close` | `too-many-deletes`, counts 0/0/2 |
| Y8 rule | as Y1; a rule in the fake marks new entries uncleared | as Y1 | `done`, `pushed` `[r1]`, balance 1000000 cleared and −12000 uncleared, `differences` 1 |
| Y9 wrong key | `open` gives `unauthorized` | only `open`, `close` | `stopped` at `open`, account null; all mapped accounts `not-done` |
| Y10 clean-up fails | as Y1; `close` gives `cleanup-failed` | as Y1 | as Y1, with `closeError` `cleanup-failed` |

Counts are creates/updates/deletes.

Work folder examples. `W` is an existing directory with mode 0700 outside the repository, unless stated. `A` and
`B` stand for `actual-run-` with 32 times the digit `a` or `b`. `N` is the new folder.

| # | Before | Call | Result | In `W` afterwards |
|---|---|---|---|---|
| Z1 first run | empty | open | ok, `N` | `actual-lock`, `N` |
| Z2 normal end | after Z1, with `N/budget/data.txt` | `remove` | ok | `actual-lock` |
| Z3 after a crash | `actual-lock`, `A/budget/data.txt`, `B` | open | ok, `N` | `actual-lock`, `N` |
| Z4 other files | `notes.txt`, `actual-run-old/data.txt` | open | ok, `N` | both unchanged, `actual-lock`, `N` |
| Z5 second run | after Z1 | open again | `busy` | `actual-lock`, `N` |
| Z6 missing | `W` does not exist | open | `work-folder` | `W` still does not exist |
| Z7 readable by others | empty, mode 0755 | open | `work-folder` | empty, mode 0755 |
| Z8 stuck item | `actual-lock`, `A/a.txt`, `A/stuck/data.txt`, `A/z.txt`, `B/data.txt`; `A/stuck` has mode 0500 | open | `cleanup-failed` | `actual-lock`, `A/stuck/data.txt`; `A/stuck` still has mode 0500 |

Library process examples. The options are `serverUrl` `"https://actual.example"`, `budgetId` `"synthetic-budget"`,
`apiKey` `"synthetic-key"`, `encryptionPassword` null and an empty work directory `W`. `stepTimeoutMs` is 10000, and
500 in V3. The stand-in holds the accounts and entries of the Connection examples. After every example, `W` holds only
`actual-lock`.

| # | Situation | Result |
|---|---|---|
| V1 full run | `runPush` as Y1, then Y2 with a new client and a stand-in that has kept the entries | as Y1 and Y2, `stopped` and `closeError` null |
| V2 redirect | the stand-in answers `open` with `redirected` | `stopped` at `open`, account null, `redirected`; `closeError` null |
| V3 silence | as Y1; the stand-in never answers `sync` | `stopped` at `sync`, `acc-001`, `timeout`; `closeError` null |
| V4 crash | as Y1; the stand-in ends itself during `create` | `stopped` at `create`, `acc-001`, `failed`; `closeError` null |
| V5 wrong answer | as Y1; the stand-in gives an entry the amount 0.5 | `stopped` at `entries`, `acc-001`, `invalid-response`; `closeError` null |
| V6 star in the path | as Y1; `W` is a directory named `work*dir` | `stopped` at `open`, account null, `work-folder`; `closeError` null |

Messages of V1, the first two: `{"id": 1, "call": "open", "start": {…}}`, answered with
`{"id": 1, "result": {"ok": true, "value": {"serverVersion": "26.12.0"}}}`, and `{"id": 2, "call": "accounts"}`,
answered with `{"id": 2, "result": {"ok": true, "value": [{"actualAccountId": "act-001", "closed": false}, …]}}`.
Each is one line.

Library calls examples. The options are those of the Library process examples, and `dataDir` is the work folder. `t1` is
the library's transaction with `id` `"e-1"`, `account` `"act-001"`, `date` `"2026-03-12"`, `amount` −12000,
`imported_id` `"r1"`, `cleared` true, `reconciled` false, `is_parent` false, `is_child` false and `transfer_id` null.
`getBudgets` gives `[{id: "local-1", groupId: "synthetic-budget"}, {groupId: "synthetic-budget"}]`.

| # | Call and situation | Calls to the library | Result |
|---|---|---|---|
| W1 open | `open`, no password | `init({serverURL: "https://actual.example", sessionToken: "synthetic-key", dataDir, verbose: false})`, `downloadBudget("synthetic-budget")`, `getBudgets()`, `loadBudget("local-1")`, `sync()`, `getServerVersion()` gives `{version: "26.12.0"}` | `serverVersion` `"26.12.0"` |
| W2 encrypted | `open` with the password `"synthetic-password"` | as W1, but `downloadBudget("synthetic-budget", {password: "synthetic-password"})` | as W1 |
| W3 no password | `open`; `downloadBudget` rejects with code `missing-key` | `init`, `downloadBudget` | `password-required` |
| W4 accounts | `accounts`; the library gives `act-001`, open, and `act-003`, closed, each with a name and a balance | `getAccounts()` | `[{actualAccountId: "act-001", closed: false}, {actualAccountId: "act-003", closed: true}]` |
| W5 entry | `entries("act-001")`; the library gives `t1` | `getTransactions("act-001")` | one entry: `e-1`, `importedId` `r1`, −12000, 2026-03-12, cleared, not reconciled, split or a transfer |
| W6 split and transfer | as W5, with `t1` as a split parent with two parts, and a second one with `transfer_id` `"e-9"` and `imported_id` null | as W5 | two entries: `e-1` split with −12000, and one that is a transfer with `importedId` null |
| W7 bad amount | as W5, with the amount −120.5 | as W5 | `invalid-response` |
| W8 create | `create("act-001", …)` with X2's entry and one of −5000 on 2026-03-13, uncleared, `importedId` `r2`, `payeeName` null | `addTransactions("act-001", [{date: "2026-03-12", amount: -12000, cleared: true, imported_id: "r1", payee_name: "GROCERY 1"}, {date: "2026-03-13", amount: -5000, cleared: false, imported_id: "r2"}], {learnCategories: false, runTransfers: false})` | null |
| W9 update | `update` of `e-1` with the changes of X3 | `updateTransaction("e-1", {date: "2026-03-12", amount: -12550, cleared: true})` | null |
| W10 remove | `remove` of `e-1` | `deleteTransaction("e-1")` | null |
| W11 sync fails | `sync`; the library rejects with code `network-failure` | `sync()` | `unreachable` |
| W12 redirect | as W11, after the replaced `fetch` has refused a redirect | `sync()` | `redirected` |
| W13 incompatible | `open`; `downloadBudget` succeeds, `loadBudget` rejects with code `out-of-sync-migrations` | `init`, `downloadBudget`, `getBudgets`, `loadBudget` as in W1 | `incompatible` |
| W14 budget not listed | `open`; `getBudgets` gives `[{id: "local-2", groupId: "other-budget"}]` | `init`, `downloadBudget`, `getBudgets` as in W1 | `invalid-response` |
| W15 before open (T058) | `entries("act-001")`, no `open` before it | none | `failed` |
| W16 wrong answer after a redirect (T058) | `accounts`, after the replaced `fetch` has refused a redirect; `getAccounts` resolves with null | `getAccounts()` | `invalid-response` |
| W17 blob address (T058) | the replaced `fetch` for `"https://actual.example"` gets `"blob:https://actual.example/00000000-0000-4000-8000-000000000000"` | none; the recorded `fetch` is not called | rejected with a `TypeError`; `refused()` gives `"address"` |

Writing files without fsync (T058, ADR 0018). `W` is the work folder; the data is `{"_synthetic": true}`.

| # | Call and situation | Calls to the recorded `writeFile` | Result |
|---|---|---|---|
| W18 flush removed | `withoutFlush(writeFile)("W/metadata.json", data, {encoding: "utf8", mode: 0o644, flush: true})` | `("W/metadata.json", data, {encoding: "utf8", mode: 0o644})` | the promise of the recorded call; the caller's object still has `flush: true` |
| W19 options text | `withoutFlush(writeFile)("W/a.txt", data, "utf8")` | `("W/a.txt", data, "utf8")` | the promise of the recorded call |
| W20 under the limits | a test program with the limits of §Library process writes `W/b.json`: plain, then with `flush: true`, then with `flush: true` after `removeFlush(fs)` | the real `fs.promises.writeFile` | ok; rejected with code `ERR_ACCESS_DENIED`; ok, and `W/b.json` holds the data |

## Config options

New instance-config fields. A follow-up config task adds them to the `src/config` schema. Owner values live
in the private instance config; the values below are synthetic.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `accounts[].actual` | object | absent (the account is not pushed) | Maps the account to an account in Actual | see below |
| `accounts[].actual.account_id` | non-empty string, different for every account | required within `actual` | Id of the account in Actual, which the user has created there | `"synthetic-actual-account-1"` |
| `accounts[].actual.start_date` | `YYYY-MM-DD` | required within `actual` | First day that is pushed; the starting balance in Actual covers everything before it | `"2026-03-01"` |
| `actual.max_deletes_per_account` | integer ≥ 0 | required | Most entries that one run may delete in one account; with more, nothing is written there | `10` |
| `actual.work_dir` | absolute path, outside this repository | required | Directory for the budget copy that exists during a run. It must exist on a local file system, with access for the app's user only (mode 0700), and its real path must not contain a `*`. The copy is unencrypted, so a memory-backed directory is recommended; the service setup creates it at every start | `"/run/example-app/actual"` |
| `actual.encryption_password_ref` | `secret:<name>` | absent (an encrypted budget is refused) | The password of a budget with end-to-end encryption | `"secret:actual-encryption-password"` |
| `actual.step_timeout_ms` | integer from 1 to 2147483647 | required | Time limit for one client call, a full budget download included | `60000` |

The config task also adds the check that each `account_id` is used once. `resolvePushTargets` does not
check it.

T060 specifies these fields in `src/config/SPEC.md` § Actual sync options. At load, config checks only the
`work_dir` string (absolute, no `..` segment, no `*`, no whitespace or control character); being outside the
repository, mode 0700 and the real path stay run-time checks of §Work folder and §Library process.

Existing and unchanged: `actual.server_url`, `actual.budget_ref` and `actual.api_key_ref`.

## Out of scope

- Not in T058, but in the follow-up tasks listed here: the config fields below, storing the `pushed` list, the push
  command and the check by hand.
- Any dependency but `@actual-app/api` 26.12.0, also a zip package for the tests of B14.
- An automated test of a successful `open` with the real library, because it needs a server that answers a sync. The
  check by hand covers it.
- Limiting the process's network access to one server outside the program, for example with a firewall.
- Patching `@actual-app/api`, turning off the permission model or loosening any of its limits to let fsync through, and
  removing `flush` from any file call but `fs.promises.writeFile` (ADR 0018).
- Changing how `pnpm test:prove` copies `node_modules`: an owner chore outside the task roles.
- T060: Config: Actual account mapping and run settings. It adds all the fields above.
- Storing the `pushed` list and wiring the run: T061 (`src/store/SPEC.md` §Pushed lists and
  `src/push-command/SPEC.md`). It resolves the secrets, has a preview flag, and calls `close` when `stopped`
  resolves. Its records come from the store since T084; a synthetic file stays as a test input.
- The entry file of the push command, how it is started, and the steps of the check by hand: T062
  (`src/push-command/SPEC.md` §Entry file). T062 also adds M6 and M7 here, for two T056 points without a test.
- Storing records and balances, the fetch and the schedule (ingest and store).
- Running the library as a separate user of the operating system.
- Creating the work directory or changing its permissions, checking that it is memory-backed, and overwriting
  deleted data. Checks of access lists (ACLs), of parent directories and for a run as root.
- Retrying within a run, and continuing with other accounts after a failed client call.
- Comparing Actual's balance with the bank's (`src/push-command/SPEC.md` §Balance in Actual, T111), and
  matching transfers (`src/reconcile/SPEC.md` §Transfer matching, T086), which only shows the pairs. Both sides of a
  transfer between own accounts are pushed as two ordinary entries.
- Sending the `kept` list, deletes, account issues, a stopped run or a `closeError` anywhere (alerts). `kept` repeats on every push while
  the difference exists, so limiting repeated messages belongs there.
- Creating accounts, categories, rules or balances in Actual, and reading categories back.
- Matching hand-typed entries to records, and removing entries when `start_date` moves to a later day.
- Pushing loans and loan balances.

## Open questions

The facts below were checked on 2026-12-19 by reading the source of one Actual release, not by running it.
None of the open points blocks Push or the run in §Connection.

For the work folder:

- On Linux the SQLite lock is released when the process ends, also when it is killed, and it keeps out a second
  connection in the same process. Closing the file another way in that process drops it [V] (fact
  `sqlite.lock_release`, checked 2026-12-19 by reading documentation and source, not by running it). That this
  also holds for an empty file, which the lock file is, and for other kernel releases than the one read, is [L].
  K6 and K7 test it in practice.
- Whether Node.js closes an SQLite connection that nothing refers to any more [L]. K15 tests that the lock holds
  in any case.
- A process for the library that outlives a crashed app for a moment could still write while the next run
  deletes its folder. The deletion then works or gives `cleanup-failed` [L].

For the library process. Both facts were checked on 2026-12-20 by reading documentation and source. Some of this was
also tried on Node.js 26.13.1 with invented values, without the library:

- How the permission flags treat a directory, a `*` in a path and symbolic links, and that the message channel needs
  no permission [V] (fact `node.permission_model`). Tried: with an empty environment, messages worked both ways,
  reading outside a granted directory, starting a process and starting a worker thread were refused, and a `*` opened
  a second directory with the same beginning. Limits on writing were not tried; L12 tests them.
- A process with these limits opened the inspector of the process that started it, by sending SIGUSR1. With
  `--disable-sigusr1` on the latter, it did not. Both were tried.
- `--use-system-ca` needs no environment variable and also applies to the global `fetch` [V]; that it works under the
  permission model is [L] (fact `node.system_ca`). Tried: with both, a connection without TLS to localhost worked. A
  certificate that only the operating system trusts is part of the check by hand.
- Tried for the message channel, with the same limits and an empty environment: messages in both directions over the
  standard input and file descriptor 3, one of 5 million characters, and a broken line that the app caught. A process
  that waited on its standard input ended when the app's process was killed. It was not tried during a call; L14 tests
  that. Whether `node:net` is the best way to write to the descriptor is for the plan [U].
- Also tried, for T056: one line of 67108864 characters with nested empty lists ended a Node.js process with a heap of
  1024 MB, which cannot be caught; one of 16777216 characters was read, with about 500 MB in use. This was the reading of
  the JSON alone; M5 tests the whole way. The app saw at once that descriptor 3 was closed, and a closed standard input
  at the next message. A process in a call, but not in synchronous code, ended when the app's process was killed. How
  much memory a run has where the app is installed is not known [?]; with a much smaller heap, M5 says nothing.
- Tried for T062 on 2026-12-21, with the process replaced in memory: a line of 16777216 characters in pieces of one byte
  took about 2.5 s and 26 MB more memory, and a line that starts with a byte order mark was broken [L]. So M6 and M7
  should hold without a change to the code.
- The process can inherit open file descriptors from the program that starts the app, and the library could use them.
  Tried: an open pipe or socket with a high number, passed on by the program that started the tests, was also open in
  the process [L]. Whether this happens where the app is installed is not known [?]. Decided in the T061 spec phase
  [U: decision, owner]: the app does not close them. It must be started without inherited descriptors, for example by
  a service manager that passes only the standard input, output and error. `src/push-command/SPEC.md` §Starting the
  command says so, and H8 there lists the library process's descriptors by hand. Node.js cannot tell
  inherited descriptors from its own, so closing them in the app was not chosen [L].

For the library calls. These points were written before the library was installed; those tried since say so:

- The form of the list that `getBudgets` gives: the downloaded budget has an `id` and a `groupId` equal to the budget
  id, the server's copy of the same budget is a second item without `id`, and `loadBudget` does nothing with a budget
  that is already open [L] (fact `actual.api.budget_list`, checked 2026-12-21 by reading the source of 26.12.0, partly
  summarised, not run). This is the form that "Opening", B4, B5 and the examples assume. B11 and B14 run it; if the real
  form differs, the implementation stops and asks, and this SPEC is changed first.
- After a refused redirect, an answer of the wrong form gives `invalid-response`, not `redirected` (decided by the owner
  in the spec phase of T058; "Errors").
- The development sandbox of an AI session denies reading `*.sqlite` files, so B11 and B14 cannot run there [L, tried
  2026-12-21]. The owner runs those files outside it; the implementer changes no test or setting for it.
- Node.js, under the permission model, loads `library-main.ts` and the library with read access to only the two
  directories in `readable`, and the library uses the replaced `fetch` [L, B10 passed on 2026-12-21].
- Node.js refuses every fsync under the permission model [L, tried on Node.js 26.13.1 on 2026-12-21]; whether the
  Node.js documentation says so, and for which releases, is unknown [?] (fact `node.permission_fsync`, a placeholder).
  B17 shows it on the installed release.
- That the library takes `writeFile` from the shared `fs.promises` object when it calls it, so that `removeFlush` reaches
  it, is [L] from reading the dist code of 26.12.0. B11 and B14 test it.
- Whether the library accepts an uncompressed zip of a budget file [U]. B14 tests it.
- That `downloadBudget` succeeds although the file could not be opened is [L]; that `loadBudget` then gives the reason is
  [V] from the source (fact `actual.api.open_methods`). If `downloadBudget` failed without a `code` instead, `open` would
  give `failed`. B14 tests it.
- Whether a small server on localhost can hand out an invented budget file that the library accepts, for B14 [U]. If
  not, the implementation stops and asks.
- The library can create a budget without a server, for B11 [V] (fact `actual.api.offline_budget`). How the test makes a
  transfer and a reconciled entry there is [L].
- Whether the library uses a `fetch` that was replaced before it is loaded [L]. B10 tests it. If it does not, the
  implementation stops and asks.
- Whether the library works under Node's permission model with the limits of §Library process, also without worker
  threads [?], and on the Node.js version in `package.json` [?] (facts `actual.api.dependencies` and
  `actual.api.node_runtime`). B10 and B11 test it. If it does not, the implementation stops and asks.
- In the current `node_modules`, no symbolic link leads out of it, and a package loads with read access to only
  `src/actual-sync` and `node_modules`. Both were tried with an installed package; B15 and B10 test it for the library.
- That `getTransactions` without dates gives every transaction is [L] (fact `actual.api.read_write_methods`). B11 tests
  it with old and future dates.

Other points:

- A new entry can carry a chosen `imported_id`, which is returned unchanged [V]; Actual does not make it
  unique [V] (fact `actual.api.imported_id`). No length limit was found, but long ids are untested [?]. B11
  tests them without a server, and the check by hand with one. If they do not fit, the implementation stops and asks,
  because a shorter form also changes §Push.
- `importTransactions` can merge a new entry into a hand-typed one, which would break P10;
  `addTransactions` does no matching [V] (fact `actual.api.import_matching`).
- The user's Actual rules run when an entry is created [V] (same fact). If a rule changes the amount, date
  or cleared status, the next push puts it back (P4). Rules do not run on an update [V] (fact
  `actual.api.rules_on_update`), so it then stays that way.
- A rule that turns a new entry into a transfer can add an entry to an account whose balance was already read
  back in the same run. The next run then reads the new balance [L].
- The user can change Actual while a run is in progress. An entry locked after it was read could still be
  changed once [L]. The time between reading and writing one account is short.
- When the user turns an entry into a transfer, Actual creates a new entry in the other account without
  looking for an existing one [V] (fact `actual.api.transfer_side_effects`). If that account is also pushed,
  the transfer counts twice there until the user removes one. The balance check of reconcile does not see it, because it
  reads only stored records; comparing Actual's balance with the bank's shows it [L]
  (`src/push-command/SPEC.md` §Balance in Actual, built by T113 and T114).
- `@actual-app/api` keeps an unencrypted copy of the budget on disk [V] (fact `actual.api.local_budget_copy`).
  ADR 0015, ADR 0016 and §Work folder settle where it may live and when it is deleted.
- The API does not compare its version with the server's, but refuses an incompatible budget file [V] (fact
  `actual.api.version_compatibility`). Whether syncing works in every combination of releases is unknown [?].
- A split entry is never changed, so an item that the user splits while it is pending stays uncleared after
  booking. It stays in `kept` until the user corrects it [L]. The same holds for a transfer whose amount changes.
- A bank that gives a booking date before the purchase date could move an existing entry to before
  `start_date`, where it is also part of the starting balance [U]. The balance check of reconcile does not see it, because
  it reads only stored records; comparing Actual's balance with the bank's shows it [L]
  (`src/push-command/SPEC.md` §Balance in Actual, built by T113 and T114).
