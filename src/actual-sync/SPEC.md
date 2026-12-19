# Actual sync: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Pushes clean transactions to a self-hosted Actual Budget through `@actual-app/api`, using an API key
scoped to one budget, and reads Actual's balances back for reconcile. It never writes a balance.

The module has three parts:

- **Push** (T047, amended in T048): pure logic. From the stored records and what Actual holds now, it decides
  what to create, update, delete or leave alone.
- **Connection** (T049, amended in T050): one run that opens the budget, reads, plans, writes, reads back and
  closes. It reaches Actual through a small interface (ADR 0015).
- **The client** (T051 for the work folder; the rest is a follow-up spec task): the implementation of that
  interface with `@actual-app/api`, and the private folder for its budget copy (ADR 0016).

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
  start date is created there. The old entries stay where they are. `planPush` cannot check this; the task
  that stores the list implements it.
- The caller saves `pushedAfter` only after all operations have succeeded. If a push stops halfway, the
  next one reads Actual again and plans only what is missing. With `runPush` (§Connection), the list to save
  is `pushed` of a `done` account.
- A user who deletes an entry between an interrupted push and the next one gets it back once, because the
  list was not saved. This is accepted: a missing purchase is worse than one to delete again.

#### Balances

"Push balances" means reading back, never writing. The user enters the starting balance in Actual: the
bank's booked balance at the end of the day before `start_date`. After a push, the connection reads the
entries again and returns `actualBalance` for each account, and reconcile compares it with the bank's. The
app never creates an opening balance or an adjustment entry.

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

The client implements `ActualClient` with `@actual-app/api` (ADR 0015, ADR 0016). It has two parts:

- **Work folder** (T051): the private folder for the unencrypted budget copy. Specified here.
- **Library client** (follow-up spec task): the calls to the library. Its requirements are listed below.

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

#### Requirements for the library client

Decided in T049 and T051. The follow-up spec turns them into criteria.

- **Own process.** `open` first opens the work folder and then starts one child process, the only place that
  loads the library. The process gets its values as messages, never as arguments or environment variables, and
  inherits no secret. Its output is discarded, because the library always prints warnings and errors, which can
  hold budget data [V] (fact `actual.api.console_output`). It ends by itself when the app's process is gone.
- **Budget copy.** The library keeps an unencrypted copy of the budget on disk [V] (fact
  `actual.api.local_budget_copy`). It is kept only in the work folder. `close` ends the process, waits until it is
  gone, and then removes the folder.
- **Time limit.** Every call, `close` included, ends within `actual.step_timeout_ms`. A call that passes it
  gives `timeout`, and the process is ended.
- **Stop signal.** `close` may be called at any time, also during another call, and more than once. A command
  that receives a stop signal can so delete the budget copy before it exits.
- **Login.** The API key goes to `init` as `sessionToken`, without `password` [V] (fact
  `actual.api.api_key_login`). The key and the encryption password go only to the configured server.
- **Encrypted budgets.** Supported when `actual.encryption_password_ref` is set, else `password-required`.
- **Versions.** The client never compares versions. A budget that does not open gives `incompatible`, before
  anything is written. The server's version is returned so that a difference can be shown.
- **Sync.** The library also sends changes by itself, and a failure of that does not reach the caller. Only
  `sync()` reports one [V] (fact `actual.api.sync_behaviour`). So only a successful `sync()` counts.
- **Errors.** Library codes become error kinds [V] (fact `actual.api.error_codes`). What cannot be told apart is
  `failed`. Library messages are never passed on.
- **Mapping.** Creation uses a method that does not match existing entries [V] (fact
  `actual.api.import_matching`). A split entry is given once. An amount that is not a safe integer, or an
  invalid date, gives `invalid-response`.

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
      §Push, §Connection and, once the work folder is implemented, §Work folder (K1). The boundary test sees no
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
      network, disk, a timer, a clock or the console. (K1 widens both points for the work folder, and the
      library client will do so for its own files.)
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
      these. It too imports no package and uses no network, timer, clock or console. C1 stands for all others.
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

## Config options

New instance-config fields. A follow-up config task adds them to the `src/config` schema. Owner values live
in the private instance config; the values below are synthetic.

| Name | Type | Default | Description | Example |
|---|---|---|---|---|
| `accounts[].actual` | object | absent (the account is not pushed) | Maps the account to an account in Actual | see below |
| `accounts[].actual.account_id` | non-empty string, different for every account | required within `actual` | Id of the account in Actual, which the user has created there | `"synthetic-actual-account-1"` |
| `accounts[].actual.start_date` | `YYYY-MM-DD` | required within `actual` | First day that is pushed; the starting balance in Actual covers everything before it | `"2026-03-01"` |
| `actual.max_deletes_per_account` | integer ≥ 0 | required | Most entries that one run may delete in one account; with more, nothing is written there | `10` |
| `actual.work_dir` | absolute path, outside this repository | required | Directory for the budget copy that exists during a run. It must exist on a local file system, with access for the app's user only (mode 0700). The copy is unencrypted, so a memory-backed directory is recommended; the service setup creates it at every start | `"/run/example-app/actual"` |
| `actual.encryption_password_ref` | `secret:<name>` | absent (an encrypted budget is refused) | The password of a budget with end-to-end encryption | `"secret:actual-encryption-password"` |
| `actual.step_timeout_ms` | integer ≥ 1 | required | Time limit for one client call, a full budget download included | `60000` |

The config task also adds the check that each `account_id` is used once. `resolvePushTargets` does not
check it.

Existing and unchanged: `actual.server_url`, `actual.budget_ref` and `actual.api_key_ref`.

## Out of scope

- Follow-up task: Actual sync: library client in its own process (spec). It covers §Requirements for the library
  client; the code then gets a task of its own, with the new dependency.
- Follow-up task: Config: Actual account mapping and run settings. It adds all the fields above.
- Storing the `pushed` list, records and balances (store), and wiring fetch → store → push. That includes
  resolving the secrets, the schedule, a command for the preview, and a handler that calls `close` when the
  command gets a stop signal (SIGINT, SIGTERM or SIGHUP) and exits after it.
- Creating the work directory or changing its permissions, checking that it is memory-backed, and overwriting
  deleted data. Checks of access lists (ACLs), of parent directories and for a run as root.
- Retrying within a run, and continuing with other accounts after a failed client call.
- Comparing balances and matching transfers (reconcile). Both sides of a transfer between own accounts are
  pushed as two ordinary entries.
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

For the library client, to settle in its own spec:

- Whether the library follows redirects and could send the API key to another host [?] (fact
  `actual.api.redirects`).
- The library requires Node.js 22 or newer and needs native code through `better-sqlite3`, without an install
  script of its own [V] (fact `actual.api.node_runtime`). It has not been run on the version in `package.json`,
  and not all indirect dependencies were checked [?].
- Whether the library works under Node's permission model, which could limit its process to the work folder [?].
- How a server certificate from a private authority is accepted, when the process inherits no environment [?].

Other points:

- A new entry can carry a chosen `imported_id`, which is returned unchanged [V]; Actual does not make it
  unique [V] (fact `actual.api.imported_id`). No length limit was found, but long ids are untested [?]. If
  they do not fit, the client task has to choose a shorter form, which also changes §Push.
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
  the transfer counts twice there until the user removes one; reconcile would report it [L].
- `@actual-app/api` keeps an unencrypted copy of the budget on disk [V] (fact `actual.api.local_budget_copy`).
  ADR 0015, ADR 0016 and §Work folder settle where it may live and when it is deleted.
- The API does not compare its version with the server's, but refuses an incompatible budget file [V] (fact
  `actual.api.version_compatibility`). Whether syncing works in every combination of releases is unknown [?].
- A split entry is never changed, so an item that the user splits while it is pending stays uncleared after
  booking. It stays in `kept` until the user corrects it [L]. The same holds for a transfer whose amount changes.
- A bank that gives a booking date before the purchase date could move an existing entry to before
  `start_date`, where it is also part of the starting balance [U]. Reconcile would show the difference.
