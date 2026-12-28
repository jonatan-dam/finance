# Store: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Encrypted SQLite store for raw responses, transactions, balances, tokens, loan entries and investment entries. The only
module that touches disk. It also fetches Skatteetaten's text-format withholding tables, checks them
against pinned values and keeps them in the instance's private data directory, outside this repository
(T009, ADR 0008). It writes encrypted backups of the store file to a directory that the caller names (T115, ADR 0022),
and makes a store file from such a backup again (T116).

## Public API (TypeScript signatures)

All exports go through `src/store/index.ts`.

### Schema

Minimal, introduced by T015 (ADR 0011). The store is one SQLite file opened with the built-in
`node:sqlite` (`DatabaseSync`); no new dependency. Its schema version is `PRAGMA user_version`.
Migrations are forward-only, numbered from 1, and each runs in one transaction together with the
`user_version` update. The code knows `SUPPORTED_SCHEMA_VERSION` (1 after T015) as a named constant in
`src/store/schema.ts` (a format version, not a financial value). T061 adds migration 2 and makes it 2
(§Pushed lists). Migration 3 makes it 3 (§Import data, T064), migration 4 makes it 4 (§Consents, T070),
migration 5 makes it 5 (§Sent alerts, T109), migration 6 makes it 6 (§Loan balances, T128), and migration 7 makes it 7
(§Investment entries, T137).

Version 1 (migration 1):

```sql
CREATE TABLE store_meta (name TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID;
CREATE TABLE scenarios (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
-- plus one store_meta row, name 'key-check' (see Encryption)
```

No column holds a time stamp, a name or any other plain-text detail of a document. Later tasks add
tables for transactions, balances, tokens and loan entries as new migrations.

### Encryption

Minimal, introduced by T015 (ADR 0011): field encryption, one sealed value per stored document, with
`node:crypto` only. Whole-database encryption (SQLCipher style) would need a new dependency and is not
used.

- **Key**: the caller passes the data key as exactly 32 bytes, resolved from `store.key_ref` with
  `src/secret-refs` (T032). Store never writes the key or anything derived from it to disk, a log or an
  error.
- **Subkeys**: HKDF-SHA256 (`hkdfSync`) of the data key, empty salt, 32 bytes each, with info
  `"finance-store/key-check/v1"` and `"finance-store/scenario/v1"`. The subkeys are derived once when
  the store opens; the caller may overwrite its key buffer after that.
- **Seal**: AES-256-GCM with a fresh 12-byte nonce from `randomBytes` and a 16-byte tag. Stored blob
  = `0x01` (format byte) ‖ nonce ‖ ciphertext ‖ tag.
- **Associated data** (UTF-8, not stored): for a scenario `"scenario\0" + id + "\0" + revision`
  (revision in decimal); for the key check `"key-check"`. A blob copied to another id or revision
  therefore fails to open.
- **Key check**: migration 1 stores the sealed constant plain text `"finance-store key check v1"`
  under `store_meta` name `key-check`. Opening an existing store opens this blob first; if that fails
  the result is `wrong-key`.
- **Opening a blob** fails on a format byte other than `0x01`, a blob shorter than 29 bytes, or a tag
  that does not verify. Store does not distinguish these cases in its errors.

<a id="scenarios"></a>

### Scenarios

The two ports that `src/planner-web/SPEC.md` § Local server defines (T007), implemented in store
(T015). Store may not import `planner` or `planner-web`, so it declares structurally identical types
under the same names, and the composition root passes store's objects where planner-web expects its
own. The result type is core's `MoneyResult`.

```ts
import type { MoneyResult } from "../core/index.js";

// ---- Port types, structurally identical to src/planner-web/SPEC.md § Local server ----

/** A saved scenario: an opaque JSON document with its revision (1 on create, +1 per update). */
export type ScenarioRecord = { readonly id: string; readonly revision: number; readonly document: unknown };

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
  update(id: string, revision: number, document: unknown): Promise<MoneyResult<ScenarioRecord, RepositoryError>>;
  /** Deletes only if the stored revision equals `revision`, else `revision-conflict`. */
  remove(id: string, revision: number): Promise<MoneyResult<null, RepositoryError>>;
};

export type BaselineReadError =
  | { readonly kind: "missing" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "invalid-json" };

/** Reads the baseline document (parsed JSON) again on every call; there is no way to write it. */
export type BaselineSource = () => Promise<MoneyResult<unknown, BaselineReadError>>;

// ---- Store's own types ----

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
  /** Closes the database; idempotent. Every repository call after it gives `storage`. */
  close(): void;
};

/** Arguments of `createBaselineSource`; the caller resolves `planner_web.baseline_path_ref`. */
export type BaselineSourceOptions = {
  /** Absolute path of the baseline JSON file, no `..` segment. */
  readonly path: string;
  /** Largest accepted file in bytes; a positive safe integer. */
  readonly maxBytes: number;
};

// ---- Functions ----

/** Opens (and if needed creates and migrates) the store database, checks the key and returns its repositories. */
export function openStore(options: OpenStoreOptions): Promise<MoneyResult<Store, StoreOpenError>>;

/** Returns a read-only baseline source for a plain JSON file; touches no disk until called. */
export function createBaselineSource(options: BaselineSourceOptions): BaselineSource;
```

#### Rules

**Arguments** (programmer or wiring errors, so they throw instead of returning an error; a message
names the argument only, never its value):
1. `openStore`: `path` absolute (`node:path` `isAbsolute`) with no `..` segment; `key` a `Uint8Array`
   of length 32; `busyTimeoutMs` an integer from 0 to 2147483647; `maxScenarioBytes` a positive safe
   integer. Otherwise the returned promise rejects with `RangeError`, and nothing touches disk.
   SQLite ignores a larger busy timeout without an error and then does not wait for a lock at all, so
   such a value is refused, not cut to the limit. The limit is a technical constant of SQLite, kept as
   a named constant in `src/store`; it is not config and not a fact (T076).
2. `createBaselineSource`: `path` absolute with no `..` segment and `maxBytes` a positive safe integer,
   else it throws `RangeError` synchronously.
3. Repository methods: `id` matches `^[a-z0-9][a-z0-9-]{0,63}$` (planner-web's `scn-` plus 16 hex
   digits fits); `revision` is a safe integer ≥ 1. Otherwise the promise rejects with `RangeError` and
   nothing is read or written.
4. Repository `create` and `update`: the document is serialised with `JSON.stringify(document)`. If
   that throws (a cycle, a bigint) or returns `undefined` (top-level `undefined`, a function, a
   symbol), the promise rejects with `TypeError` and nothing is written. Otherwise the stored text is
   exactly that output, so nested values follow `JSON.stringify` (an `undefined` property is dropped).

**Open** (`openStore`), in this order:
1. Arguments.
2. If the parent directory is missing it is created (recursive, mode `0o700`). If the file is missing
   it is created empty with flag `wx` and mode `0o600` before SQLite opens it, so the database never
   exists with a wider mode. The modes of an existing directory or file are left as they are. A
   file-system or SQLite error here, or a file that SQLite cannot read as a database, gives
   `open-failed`.
3. `PRAGMA busy_timeout = busyTimeoutMs`. The journal mode is left at SQLite's default.
4. Read `user_version`. Above `SUPPORTED_SCHEMA_VERSION`: `schema-too-new` with `found` and
   `supported`, and nothing is written. 0 with any table in `sqlite_master`: `corrupt`
   `unknown-tables`, nothing written. 0 and empty: run migration 1 and write the key check (one
   transaction).
5. Key check: no `key-check` row gives `corrupt` `missing-key-check`; a row that fails to open gives
   `wrong-key`.
6. Below the supported version: run the missing migrations in order, each in its own transaction. A
   failing migration is rolled back and gives `open-failed`; the ones before it stay. This comes after
   the key check, so a store opened with a wrong key is never migrated (T061; the order in this text
   was corrected in T065).
7. On any error after the database was opened, it is closed again before the result is returned.

**Repository calls**: each call is one SQLite transaction (`BEGIN IMMEDIATE` for writes, a plain read
otherwise) and either completes or changes nothing. Order inside a call: arguments (throw), then
serialisation (throw), then size, then the database.
- **Size**: the UTF-8 length of the JSON text above `maxScenarioBytes` gives `storage`, nothing
  written. Exactly `maxScenarioBytes` is accepted.
- **`list`**: every row, ascending by id (SQLite `BINARY` order, equal to JavaScript's default string
  order for the allowed ids). Empty store: `ok: true` with `[]`. If any row's document fails to open
  or to parse, the whole call gives `storage`; rows are never skipped silently.
- **`get`**: no row gives `not-found`; a document that fails to open or parse gives `storage`.
- **`create`**: an existing id gives `already-exists`. Otherwise the row is written with revision 1
  and the document sealed with associated data for revision 1.
- **`update`**: no row gives `not-found`; a stored revision other than `revision` gives
  `revision-conflict`. `revision + 1` above `Number.MAX_SAFE_INTEGER` gives `storage`. Otherwise the
  row gets `revision + 1` and the new document, sealed for that revision. The old document is not
  opened.
- **`remove`**: no row gives `not-found`; a stored revision other than `revision` gives
  `revision-conflict`; otherwise the row is deleted and the result is `ok: true` with `null`.
- **Returned records** carry `JSON.parse` of the stored JSON text, a fresh value on every call.
  Mutating a returned document, or the document passed in after the call, never changes what is
  stored.
- **Storage errors**: `SQLITE_BUSY` after the busy timeout, an I/O error, a call after `close()`,
  or any other SQLite error give `storage`. `node:sqlite` is synchronous, so a busy wait blocks the
  event loop for up to `busyTimeoutMs`.

**Baseline** (each call of the returned `BaselineSource`, nothing cached between calls):
1. Open the path read-only with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`. `ENOENT` gives `missing`. A
   symbolic link as the last path component (`ELOOP`), `ENOTDIR`, `EACCES` or any other error gives
   `unreadable`. Symbolic links in parent directories are followed. Because of `O_NONBLOCK`, opening a
   named pipe never waits for a writer; for a regular file the flag changes nothing (T076).
2. `fstat` of the open file: not a regular file (a directory or a named pipe, for example), or a size
   above `maxBytes`, gives `unreadable`, and nothing is read from it. The
   read stops after `maxBytes + 1` bytes; more bytes than `maxBytes` (a file that grew) also give
   `unreadable`. The file is always closed.
3. A leading UTF-8 byte-order mark (`EF BB BF`) is dropped. The bytes are decoded with a fatal UTF-8
   `TextDecoder`. Invalid UTF-8, an empty file or text that `JSON.parse` rejects give `invalid-json`.
4. `ok: true` with the parsed value. Nothing is validated here: planner-web's `parseBaseline` does
   that.
5. The source never creates, writes, renames, deletes or changes the mode of a file or a directory.

**Errors and logs**: the store functions in this section do not log and write nothing to `console`.
Returned errors carry only the fields in the types above. Thrown errors name the argument, never a
value, a document, a key byte or a path.

### Withholding tables

The running app needs the published text-format wage tables of an income year to compute table
withholding (`src/tax`, ADR 0008). `store` downloads the zip file in an explicit fetch step and checks
it against pinned sizes and SHA-256 values. It keeps the zip byte for byte in a private directory, and
at startup returns the verified text of its single entry. `store` does not import `facts` or `tax`:
the caller reads the pinned values from facts `tax.text_tables.<year>.*` and passes them in, and it
passes the returned text to `parseWithholdingTables` and `withholdingRules` (`src/tax`). That wiring
is out of scope for T009.

```ts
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
  | { readonly kind: "size-mismatch"; readonly year: number; readonly part: TablesPart; readonly expected: number; readonly actual: number }
  | { readonly kind: "checksum-mismatch"; readonly year: number; readonly part: TablesPart; readonly expected: string; readonly actual: string }
  | {
      readonly kind: "bad-zip";
      readonly year: number;
      readonly reason: "no-end-record" | "entry-count" | "entry-name" | "method" | "encrypted" | "zip64" | "inflate";
    }
  | { readonly kind: "http-status"; readonly year: number; readonly status: number }
  | { readonly kind: "redirect-refused"; readonly year: number; readonly reason: "no-location" | "scheme" | "host" | "too-many" }
  | { readonly kind: "network"; readonly year: number }
  | { readonly kind: "timeout"; readonly year: number }
  | { readonly kind: "write-failed"; readonly year: number; readonly path: string };

/** Result of the table functions. */
export type TablesResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: TablesError };

/** Path of the stored zip for `year` inside `dir`: `<dir>/withholding-tables-<year>.zip`. Pure; does not touch disk. */
export function withholdingTablesPath(dir: string, year: number): string;

/** Checks zip bytes against `source` (sizes, both checksums, single entry) and returns the entry as text. Pure. */
export function verifyWithholdingZip(bytes: Uint8Array, source: PinnedTablesSource): TablesResult<string>;

/** Reads the stored zip for `source.year` from `dir`, verifies it and returns the entry as text; no network, never writes. */
export function loadWithholdingTables(dir: string, source: PinnedTablesSource): Promise<TablesResult<string>>;

/** Downloads, verifies and stores the zip for `source.year` in `dir`, unless a valid copy is already there. */
export function fetchWithholdingTables(
  dir: string,
  source: PinnedTablesSource,
  options: FetchTablesOptions,
): Promise<TablesResult<{ readonly status: "fetched" | "already-present"; readonly path: string }>>;
```

#### Rules

**Arguments** (checked first by `verifyWithholdingZip`, `loadWithholdingTables` and
`fetchWithholdingTables`, in this order):
1. `dir` (load and fetch only) must be an absolute path (`node:path` `isAbsolute`) with no `..` segment,
   else `invalid-dir`.
2. `source` fields, in the order of the type, else `invalid-source` naming the first bad field:
   `year` a safe integer 2000–2100 (the range of config `tax.income_year`); `url` parses as a URL with
   scheme `https:` and no user name or password; `zipSha256` and `entrySha256` match `^[0-9a-f]{64}$`;
   `zipBytes` and `entryBytes` positive safe integers; `entryName` non-empty, with no `/`, `\` or NUL.
3. `options` (fetch only): `timeoutMs` a positive safe integer and `maxRedirects` a non-negative safe
   integer. Otherwise the call throws `RangeError`, because these are programmer errors.

**Verification** (`verifyWithholdingZip`, also used by load and fetch), in this order:
1. `bytes.length !== zipBytes`: `size-mismatch`, part `zip`.
2. SHA-256 of `bytes` (`node:crypto`) ≠ `zipSha256`: `checksum-mismatch`, part `zip`, with
   `actual` the computed hex.
3. Zip structure (read with `node:zlib` only, no new dependency): no end-of-central-directory record
   gives `no-end-record`. A zip64 marker (a size, offset or count of `0xFFFF`/`0xFFFFFFFF`) gives
   `zip64`. Any number of entries other than one gives `entry-count`. An entry name not byte-equal to
   `entryName` gives `entry-name`. The encryption flag (general-purpose bit 0) gives `encrypted`.
   A compression method other than 0 (stored) or 8 (deflate) gives `method`. All of these are
   `bad-zip`.
4. The entry's declared uncompressed size ≠ `entryBytes`: `size-mismatch`, part `entry`.
5. Inflate with output capped at `entryBytes` (`maxOutputLength`). An inflate error, or output that
   reaches the cap with input left over, gives `bad-zip` `inflate`. Output length ≠ `entryBytes`
   gives `size-mismatch`, part `entry`.
6. SHA-256 of the entry ≠ `entrySha256`: `checksum-mismatch`, part `entry`.
7. The entry's bytes are decoded as UTF-8 and returned. Nothing is parsed here: the tax parser checks
   the content.

The entry name is only compared; it is never used as a file path, and nothing is extracted to disk.

**Load** (`loadWithholdingTables`): arguments, then read `withholdingTablesPath(dir, year)`. A missing
file (ENOENT) gives `missing`; any other read error (a directory, no permission) gives `unreadable`;
both name the path. Then verification. Load never creates, changes or deletes a file or a directory,
and never calls the network.

**Fetch** (`fetchWithholdingTables`):
1. Arguments.
2. If the target file exists, it is checked as by load. If it is valid, the result is
   `{ status: "already-present", path }` and `options.fetch` is never called. If it is invalid or
   unreadable, the fetch goes on, and the existing file stays until a verified replacement is renamed
   over it.
3. Request: `GET` with `redirect: "manual"` and one header, `user-agent`. Its value is a fixed generic
   string that names no person, host or instance. The request sends no cookies, credentials or other
   headers. One `AbortSignal` with `timeoutMs` covers every request and the whole body. If it fires,
   the result is `timeout`. If `options.fetch` rejects for any other reason, the result is `network`.
4. Redirects: a 301, 302, 303, 307 or 308 response without a `location` header gives
   `redirect-refused` `no-location`. The location is resolved against the current URL. A scheme
   other than `https:` gives `scheme`. A host or port that differs from `source.url`'s
   (case-insensitive) gives `host`. A redirect after `maxRedirects` have been followed gives
   `too-many`. The response body of a redirect is not read.
5. Any final status other than 200 gives `http-status` with that status.
6. Size cap: a `content-length` header above `zipBytes` gives `size-mismatch` (part `zip`, `actual`
   the header value) before the body is read. The body is read as a stream. As soon as the bytes
   received exceed `zipBytes`, the stream is cancelled and the result is `size-mismatch` (`actual` the
   count received so far). A complete body of the wrong length gives `size-mismatch` too.
7. Verification as above, of the downloaded bytes in memory.
8. Write: create `dir` (recursive, mode `0o700`) if it is missing; the mode of an existing directory is
   left as it is. Write the bytes to a new temporary file in `dir` (unique name, flag `wx`, mode
   `0o600`), flush it, then rename it to the target path. Any file-system error gives `write-failed`
   with the path, and the temporary file is removed. The result is `{ status: "fetched", path }`.

**Errors and logs**: the table functions do not log. Errors carry only the year, the kind, the
reason, sizes, hex digests, an HTTP status and the file path. They carry no response body, header
value (other than the size compared), or library error message.

<a id="access-link-file"></a>

### Access link file

The planner page's access link, written to a private file when stdout is not a terminal (T032,
ADR 0010 amendment). Store does the writing because it is the only module of the app that writes to
disk. The calls are synchronous, since planner-web's `announce` is.

```ts
/** Why the file could not be written or removed. Carries no path, link or library message. */
export type AccessLinkFileError = { readonly kind: "not-replaceable" | "io-failed" };

/** The file that holds the current access link. */
export type AccessLinkFile = {
  /** Replaces the file's content with `link` and a line break, atomically and with mode 0600. */
  write(link: string): MoneyResult<null, AccessLinkFileError>;
  /** Deletes the file if it still holds the last link this object wrote; otherwise does nothing. */
  remove(): MoneyResult<null, AccessLinkFileError>;
};

/** Returns the access-link file at `path` (absolute, no `..` segment); touches no disk until called. */
export function createAccessLinkFile(options: { readonly path: string }): AccessLinkFile;
```

#### Rules

1. **Arguments**: a `path` that is not absolute or has a `..` segment makes `createAccessLinkFile` throw
   `RangeError`. `write` throws `RangeError` unless `link` matches
   `^http://127\.0\.0\.1:[0-9]{1,5}/login\?token=[A-Za-z0-9_-]{43}$`. A message names the argument
   only. Nothing is written in either case.
2. **What may be replaced**: `write` first looks at the path without following a symbolic link there.
   Nothing there is fine. A regular file is replaced only if its whole content is one access link of
   the form in rule 1 and a `\n`. Anything else gives `not-replaceable` and stays untouched: another
   content, an empty file, a symbolic link, a directory, a named pipe (which never blocks the call) or
   a file that cannot be read. A wrong path in the config therefore does not destroy another file.
3. **Write**: a missing parent directory is created (recursive, mode `0o700`); the mode of an existing
   one is left as it is. The text goes to a new temporary file in the same directory (unique name, flag
   `wx`, mode `0o600`), which is flushed and renamed to the path. Any file-system error gives
   `io-failed`. The temporary file is then removed and the old file stays.
4. **Remove**: deletes the file only if it is a regular file whose content is the last link this object
   wrote. No file, another content, or no earlier `write` gives `ok: true` and changes nothing, so one
   process does not delete another's link. A file-system error gives `io-failed`.
5. The functions do not log. The link is a secret until it is used, so it appears in no error.

<a id="pushed-lists"></a>

### Pushed lists

The `pushed` list of each configured account, which `src/actual-sync/SPEC.md` §Push, "Repeated and interrupted
pushes", defines, stored encrypted (T061). It tells "never pushed" from "deleted by the user", so it holds record ids,
which are financial data. Store may not import `actual-sync`, so the types use plain strings.

```ts
import type { MoneyResult } from "../core/index.js";

/** The `pushed` list of each configured account. Each call is atomic; lists are encrypted at rest. */
export type PushedListRepository = {
  /** The ids saved for `accountId`; `[]` when none are saved, or when they were saved for another Actual account. */
  get(accountId: string, actualAccountId: string): Promise<MoneyResult<readonly string[], RepositoryError>>;
  /** Replaces whatever is saved for `accountId` with `ids`, saved for `actualAccountId`. */
  save(accountId: string, actualAccountId: string, ids: readonly string[]): Promise<MoneyResult<null, RepositoryError>>;
};

/** (T015; T061 adds `pushedLists`) An open store. Fields not shown are unchanged. */
export type Store = {
  // ...scenarios and close, unchanged...
  readonly pushedLists: PushedListRepository;
};
```

`src/store/index.ts` also exports the type `PushedListRepository`. No function is added.

#### Rules

**One list per account.** A list belongs to one target: one account id together with one Actual account id. There is
at most one row per account id. `get` with another Actual account id than the saved one gives `[]`, and the next
`save` replaces the row. So an account that is mapped to another Actual account starts with an empty list, as
§Push requires. Mapping it back later starts empty again [U: decision, owner, T061 spec phase].

**Schema** (migration 2, T061). `SUPPORTED_SCHEMA_VERSION` becomes 2.

```sql
CREATE TABLE pushed_lists (account_id TEXT PRIMARY KEY, document BLOB NOT NULL) WITHOUT ROWID;
```

The account id is a configured id, which may also be logged (`src/actual-sync/SPEC.md` §Push, Privacy), so it is stored
in plain text. Everything else is in the sealed document. A store at version 1 is migrated when it is opened, by the
rules of §Scenarios ("Open", step 6); its scenarios stay as they are.

**Encryption.** As in §Encryption, with the subkey info `"finance-store/pushed-list/v1"` and the associated data
`"pushed-list\0" + accountId`. The sealed text is `JSON.stringify({ actualAccountId, ids })`. A blob copied to another
account id therefore fails to open.

**Arguments** (programmer errors: the promise rejects with `RangeError`, nothing is read or written, and the message
names the argument only):

- `accountId` matches `^[a-z0-9][a-z0-9-]*$`, the rule for account ids in `src/config/SPEC.md` § Validation rules.
- `actualAccountId` is a non-empty string.
- `ids` (`save`) is an array of strings in strictly ascending code-unit order (`<`), so sorted and without repeats, as
  `pushedAfter` is. The empty array is allowed.

**Calls.** Each call is one SQLite transaction (`BEGIN IMMEDIATE` for `save`, a plain read for `get`).

- `get`: no row gives `[]`. A row whose blob fails to open, or whose text is not exactly an object with the keys
  `actualAccountId` (a non-empty string) and `ids` (an array of strings in strictly ascending order), gives `storage`.
  A valid row with another `actualAccountId` gives `[]`; otherwise its `ids`, as a fresh array.
- `save`: writes the row for `accountId`, replacing any row there, with a freshly sealed document. Other rows are not
  touched.
- `RepositoryError` kinds other than `storage` never occur here. Storage errors, and every call after `close()`, give
  `storage` as in §Scenarios.
- There is no size limit beyond SQLite's own (§Open questions).
- The calls do not log. No id, Actual account id or document appears in an error.

<a id="import-data"></a>

### Import data

What an import run (`src/ingest/SPEC.md` §Schedule) keeps: per account its fetch state, records, raw responses, events
and balances (T064, ADR 0019). Store may not import `ingest`, so every document is opaque JSON here, as scenarios are.
Ingest defines the forms and checks them when it reads.

```ts
import type { IsoDate, MoneyResult } from "../core/index.js";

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
  records(accountId: string): Promise<
    MoneyResult<{ readonly revision: number; readonly records: readonly ImportDocument[] }, RepositoryError>
  >;
  /** One raw response; `not-found` when there is none with this number. */
  raw(accountId: string, number: number): Promise<MoneyResult<unknown, RepositoryError>>;
  /** Events with a number above `after`, ascending; 0 gives all. */
  events(accountId: string, after: number): Promise<
    MoneyResult<readonly { readonly number: number; readonly document: unknown }[], RepositoryError>
  >;
  /** Every saved balance of the account, ascending by day. */
  balances(accountId: string): Promise<
    MoneyResult<readonly { readonly day: IsoDate; readonly document: unknown }[], RepositoryError>
  >;
  /** Writes all changes if the account's revision equals `revision`, else none. Returns the new revision. */
  commit(accountId: string, revision: number, changes: ImportChanges): Promise<MoneyResult<number, RepositoryError>>;
};

/** (T015; T061; T064 adds `imports`) An open store. Fields not shown are unchanged. */
export type Store = {
  // ...scenarios, pushedLists and close, unchanged...
  readonly imports: ImportRepository;
};
```

`src/store/index.ts` also exports the types `ImportRepository`, `ImportAccountState`, `ImportDocument` and
`ImportChanges`. No function is added. `imports` is a required field of `Store`, so no test or caller checks for its
absence (T065).

#### Rules

**Schema** (migration 3, T064). `SUPPORTED_SCHEMA_VERSION` becomes 3. Stores at version 1 and 2 are migrated when they
are opened, by the rules of §Scenarios ("Open", step 6); what they hold stays as it is.

```sql
CREATE TABLE import_accounts (
  account_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
CREATE TABLE import_records (
  account_id TEXT NOT NULL, record_key BLOB NOT NULL, document BLOB NOT NULL,
  PRIMARY KEY (account_id, record_key)
) WITHOUT ROWID;
CREATE TABLE raw_responses (
  account_id TEXT NOT NULL, number INTEGER NOT NULL CHECK (number >= 1), document BLOB NOT NULL,
  PRIMARY KEY (account_id, number)
);
CREATE TABLE import_events (
  account_id TEXT NOT NULL, number INTEGER NOT NULL CHECK (number >= 1), document BLOB NOT NULL,
  PRIMARY KEY (account_id, number)
) WITHOUT ROWID;
CREATE TABLE balances (
  account_id TEXT NOT NULL, day TEXT NOT NULL, document BLOB NOT NULL,
  PRIMARY KEY (account_id, day)
) WITHOUT ROWID;
```

**What is plain text**: account ids, revisions, raw and event numbers, and the day of a balance. A record id holds
amounts and text (`src/ingest/SPEC.md` §Keys), so it is never stored in plain text: `record_key` is the HMAC-SHA256 of
`accountId + "\0" + id` (UTF-8) with its own subkey. Times of fetches are inside the sealed state.

**Encryption.** As in §Encryption, with one subkey per purpose:

| Document | Subkey info | Associated data | Sealed text |
|---|---|---|---|
| state | `finance-store/import-state/v1` | `"import-state\0" + accountId + "\0" + revision` | JSON of `state` |
| record | `finance-store/import-record/v1` | `"import-record\0" + accountId + "\0" + record_key in lower-case hex` | JSON of `{ id, document }` |
| raw response | `finance-store/raw-response/v1` | `"raw-response\0" + accountId + "\0" + number` | JSON of the document |
| event | `finance-store/import-event/v1` | `"import-event\0" + accountId + "\0" + number` | JSON of the document |
| balance | `finance-store/balance/v1` | `"balance\0" + accountId + "\0" + day` | JSON of the document |
| (`record_key`) | `finance-store/record-key/v1` | none (HMAC key) | none |

**Arguments** (programmer errors: the promise rejects, nothing is read or written, and the message names the argument
only). `RangeError` for:

- an `accountId` that does not match `^[a-z0-9][a-z0-9-]*$`;
- a `revision` or `after` that is not a safe integer ≥ 0, or a raw `number` that is not a safe integer ≥ 1;
- a record `id` that is not a non-empty string or holds a lone surrogate (`isWellFormed()` is false), or an id that
  occurs twice in one `commit`, inserts and updates together. In UTF-8, all lone surrogates become the same character,
  so two such ids could get the same `record_key`. Ids made by ingest never hold one (T065);
- a `day` that is not a real calendar date in the form `YYYY-MM-DD`;
- `changes` that is not an object, or a `deleteRaws`, `insertRecords`, `updateRecords` or `appendEvents` that is not an
  array (T065);
- a `putRaw`, a `putBalance`, or an element of `insertRecords` or `updateRecords`, that is not an object. `null` is not
  an object here. An array is one, and is refused because its `number`, `day` or `id` is missing. An element of
  `appendEvents` is a document, so it may be any JSON value, also `null` (T076).

`TypeError` for a document that `JSON.stringify` cannot write, as in §Scenarios ("Arguments", rule 4). This includes
a `state` that is `undefined`.

All `RangeError` checks come before any document is serialised, and all documents are serialised before the database is
used. So a later change to an argument never reaches the store (T065). An optional field of `changes` that is
`undefined` counts as absent.

**Commit.** One `BEGIN IMMEDIATE` transaction, in this order. The first step that fails rolls back everything.

1. The stored revision (0 without a row) differs from `revision`: `revision-conflict`.
2. `deleteRaws`: deletes those raw responses. A number without a row is ignored.
3. `putRaw`: an existing number gives `already-exists`.
4. `insertRecords`: an existing id gives `already-exists`. `updateRecords`: an id without a row gives `not-found`.
5. `appendEvents`: each event gets the account's highest event number plus 1, from 1, in the order given.
6. `putBalance`: writes the row of that day, replacing any row there.
7. The state is written, sealed for `revision + 1`, and `revision + 1` is returned.

A new revision or event number above `Number.MAX_SAFE_INTEGER` gives `storage`. Because of the order, a commit may
delete a raw response and put another one with the same number. `commit` never opens a stored document: it replaces an
unreadable state, record or balance without an error. Callers read before they commit (T065).

**Reads.** Each read is one transaction, so the revision and the records that `records` returns belong together, also
when another connection writes. `state` opens the state; `records` takes the revision from its row and does not open
the state. A document that fails to open or to parse gives `storage` for the whole call; rows are never skipped
silently. So does a sealed record that is not exactly an object with the keys `id` (a non-empty string) and `document`
(T065). An account without rows gives revision 0 and empty lists. Records are ascending by id in code-unit order (`<`).
Returned values are fresh on every call.

**Errors and logs.** Storage errors, and every call after `close()`, give `storage`. The calls do not log. No error
carries an id, a day, a number or any part of a document. There is no size limit beyond SQLite's own.

<a id="consents"></a>

### Consents

One sealed document per bank for `src/consent-command/SPEC.md` §Stored document: its consent, its account links and the
sessions that still have to be ended (T070, ADR 0020). Session ids are secret, so nothing but the bank id and a revision
is plain text. Store may not import `consent-command`; the document is opaque JSON here.

```ts
import type { MoneyResult } from "../core/index.js";

/** What is stored for one bank. `revision` is 0 and `document` is null when nothing is saved. */
export type ConsentRecord = { readonly revision: number; readonly document: unknown };

/** One document per bank. Each call is atomic; documents are encrypted at rest. */
export type ConsentRepository = {
  get(bankId: string): Promise<MoneyResult<ConsentRecord, RepositoryError>>;
  /** Replaces the document if the stored revision equals `revision` (0: none yet). Returns the new revision. */
  save(bankId: string, revision: number, document: unknown): Promise<MoneyResult<number, RepositoryError>>;
  /** Every bank id with a saved document, ascending. Opens no document. */
  bankIds(): Promise<MoneyResult<readonly string[], RepositoryError>>;
};

/** (T015; T061; T064; T070 adds `consents`) An open store. Fields not shown are unchanged. */
export type Store = {
  // ...scenarios, pushedLists, imports and close, unchanged...
  readonly consents: ConsentRepository;
};
```

`src/store/index.ts` also exports the types `ConsentRepository` and `ConsentRecord`. No function is added. `consents` is
a required field of `Store`, as `imports` is (T071).

#### Rules

**Schema** (migration 4, T070). `SUPPORTED_SCHEMA_VERSION` becomes 4. Stores at versions 1 to 3 are migrated when they are
opened, by the rules of §Scenarios ("Open", step 6); what they hold stays as it is.

```sql
CREATE TABLE bank_consents (
  bank_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
```

**Encryption.** As in §Encryption, with the subkey info `"finance-store/bank-consent/v1"` and the associated data
`"bank-consent\0" + bankId + "\0" + revision` (revision in decimal). The sealed text is the JSON of `document`.

**Arguments** (programmer errors: the promise rejects, nothing is read or written, and the message names the argument
only). `RangeError` for a `bankId` that does not match `^[a-z0-9][a-z0-9-]*$`, the rule for bank ids in
`src/config/SPEC.md` § Validation rules, and for a `revision` that is not a safe integer ≥ 0. `TypeError` for a `document`
that `JSON.stringify` cannot write, as in §Scenarios ("Arguments", rule 4), `undefined` included. The `RangeError` checks
come first, and the document is serialised before the database is used. The document `null` is allowed: it reads back as
null with a revision of at least 1, so only revision 0 means that nothing is saved (T071).

**Calls.** Each call is one SQLite transaction (`BEGIN IMMEDIATE` for `save`, a plain read otherwise).

- `get`: no row gives revision 0 and null. A row whose blob fails to open or to parse gives `storage`.
- `save`: a stored revision (0 without a row) other than `revision` gives `revision-conflict`. Otherwise the row is written
  with `revision + 1` and a freshly sealed document, and `revision + 1` is returned. A new revision above
  `Number.MAX_SAFE_INTEGER` gives `storage`. The old document is not opened.
- `bankIds`: ascending in code-unit order; `[]` for an empty table.
- There is no call that removes a row. A caller that forgets a consent saves a document without it, so the revision keeps
  rising and a late `save` of another process never succeeds.
- There is no size limit beyond SQLite's own (T071). Returned values are fresh on every call.
- Other `RepositoryError` kinds never occur here. Storage errors, and every call after `close()`, give `storage`.
- The calls do not log. No error carries a bank id, a revision or any part of a document.

<a id="sent-alerts"></a>

### Sent alerts

One sealed list for `src/alerts/SPEC.md` §What the app remembers: the keys of the alerts that were sent, so that the user of the
app gets each alert once and not at every run (T109). The keys hold ids, days and, for the tax-card gap, amounts, so nothing but a
revision is plain text. Store may not import `alerts`; a key is any string here, so a new kind of alert needs no change in store.

```ts
import type { MoneyResult } from "../core/index.js";

/** The stored list. `revision` is 0 and `keys` is `[]` when nothing is saved. */
export type SentAlerts = { readonly revision: number; readonly keys: readonly string[] };

/** The one list of keys of sent alerts. Each call is atomic; the list is encrypted at rest. */
export type SentAlertRepository = {
  /** The whole list with its revision. */
  get(): Promise<MoneyResult<SentAlerts, RepositoryError>>;
  /** Replaces the whole list if the stored revision equals `revision` (0: none yet). Returns the new revision. */
  save(revision: number, keys: readonly string[]): Promise<MoneyResult<number, RepositoryError>>;
};

/** (T015; T061; T064; T070; T109 adds `sentAlerts`) An open store. Fields not shown are unchanged. */
export type Store = {
  // ...scenarios, pushedLists, imports, consents and close, unchanged...
  readonly sentAlerts: SentAlertRepository;
};
```

`src/store/index.ts` also exports the types `SentAlertRepository` and `SentAlerts`. No function is added. `sentAlerts` is a
required field of `Store`, as `consents` is.

#### Rules

**Valid list.** An array of strings in strictly ascending code-unit order (`<`), so sorted and without repeats, as both lists of
`planAlerts` are. The empty array is valid, and so is every string: the empty one, and one with a lone surrogate. Store does not
check the form of a key, and never sorts a list or removes a key.

**Schema** (migration 5, T109). `SUPPORTED_SCHEMA_VERSION` becomes 5. Stores at versions 1 to 4 are migrated when they are opened,
by the rules of §Scenarios ("Open", step 6); what they hold stays as it is.

```sql
CREATE TABLE sent_alerts (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
```

The table has at most one row, with `id` 1. The file therefore shows how often the list was saved and about how long it is, but not
how many keys it has or what they are (ADR 0011).

**Encryption.** As in §Encryption, with the subkey info `"finance-store/sent-alerts/v1"` and the associated data
`"sent-alerts\0" + revision` (revision in decimal). The sealed text is `JSON.stringify(keys)`.

**Arguments** (programmer errors: the promise rejects with `RangeError`, nothing is read or written, and the message names the
argument only). `revision` is a safe integer ≥ 0. `keys` is a valid list. They are checked in that order, before the database is used.

**Calls.** Each call is one SQLite transaction (`BEGIN IMMEDIATE` for `save`, a plain read for `get`).

- `get`: no row gives revision 0 and `[]`. A row whose blob fails to open, or whose text is not JSON of a valid list, gives
  `storage`. It is never read as an empty list.
- `save`, in this order:
  1. A stored revision (0 without a row) other than `revision` gives `revision-conflict`.
  2. A stored list that `get` cannot read gives `storage`. So `save` never replaces it, which differs from §Consents: a list that is
     lost makes every old alert go out again, and that must not happen without a decision of the user of the app.
  3. A new revision above `Number.MAX_SAFE_INTEGER` gives `storage`.
  4. Otherwise the row is written with `revision + 1` and a freshly sealed list, and `revision + 1` is returned. This also holds
     when the list equals the stored one.
- There is no call that removes the row. Forgetting every key is a `save` with `[]`, so the revision keeps rising and a late `save` of
  another process never succeeds.
- There is no size limit beyond SQLite's own. Returned values are fresh on every call.
- Other `RepositoryError` kinds never occur here. Storage errors, and every call after `close()`, give `storage`.
- The calls do not log. No error carries a key, a revision or any part of the list.

<a id="loan-balances"></a>

### Loan balances

The balances that the user of the app enters for each loan (T128). `src/loans/SPEC.md` § Monthly balances defines the document of one entry and
which entry counts for a day: the one that was added last. So the store only adds entries and returns them in the order in which they were
added. Store may not import `loans`; a document is opaque JSON here.

```ts
import type { MoneyResult } from "../core/index.js";

/** The entered balances of each loan. Entries are only added. Each call is atomic; documents are encrypted at rest. */
export type LoanBalanceRepository = {
  /** Every document of the loan, in the order in which they were added; `[]` when there is none. */
  list(loanId: string): Promise<MoneyResult<readonly unknown[], RepositoryError>>;
  /** Adds one document after all others of the loan. */
  add(loanId: string, document: unknown): Promise<MoneyResult<null, RepositoryError>>;
};

/** (T015; T061; T064; T070; T109; T128 adds `loanBalances`) An open store. Fields not shown are unchanged. */
export type Store = {
  // ...scenarios, pushedLists, imports, consents, sentAlerts and close, unchanged...
  readonly loanBalances: LoanBalanceRepository;
};
```

`src/store/index.ts` also exports the type `LoanBalanceRepository`. No function is added. `loanBalances` is a required field of `Store`,
as `sentAlerts` is.

#### Rules

**Schema** (migration 6, T128). `SUPPORTED_SCHEMA_VERSION` becomes 6. Stores at versions 1 to 5 are migrated when they are opened, by the
rules of §Scenarios ("Open", step 6); what they hold stays as it is.

```sql
CREATE TABLE loan_balances (
  loan_id TEXT NOT NULL, number INTEGER NOT NULL CHECK (number >= 1), document BLOB NOT NULL,
  PRIMARY KEY (loan_id, number)
) WITHOUT ROWID;
```

**What is plain text**: the loan id, which is a configured id like that of an account, and the number of the entry, which gives the order.
The day and the amount are only in the sealed document, because no query needs them. The file therefore shows how many entries a loan has and
how long each document is, but not the day or the amount (ADR 0011; §Open questions).

**Numbers.** The store gives each entry a number: 1 for the first one of a loan, then the highest one plus 1. No call removes or
replaces an entry, so the numbers of a loan are 1, 2, 3, … without gaps. They stay inside the store: no result carries one.

**Encryption.** As in §Encryption, with the subkey info `"finance-store/loan-balance/v1"` and the associated data
`"loan-balance\0" + loanId + "\0" + number` (number in decimal). The sealed text is the JSON of `document`. A blob that is copied to another
number or another loan therefore fails to open.

**Arguments** (programmer errors: the promise rejects, nothing is read or written, and the message names the argument only). `RangeError` for
a `loanId` that does not match `^[a-z0-9][a-z0-9-]*$`, the rule for loan ids in `src/config/SPEC.md` § Validation rules. `TypeError` for a
`document` that `JSON.stringify` cannot write, as in §Scenarios ("Arguments", rule 4), `undefined` included. The `RangeError` check comes
first, and the document is serialised before the database is used, so a later change to it never reaches the store. Any JSON value is
allowed, also `null`: whether it is a valid entry is checked by `src/loans` when it reads.

**Calls.** Each call is one SQLite transaction (`BEGIN IMMEDIATE` for `add`, a plain read for `list`).

- `list`: the documents ascending by number, as numbers and not as text (2 comes before 10). A loan without rows gives `[]`, also when the id is
  in no config. The whole call gives `storage` when one document fails to open or to parse, or when the numbers of the rows are not exactly 1,
  2, 3, … up to the number of rows. An entry that is missing or cannot be read could be the one that counts, so it is never skipped.
- `add`: takes the write lock before it reads the highest number, so two callers that add at the same time both succeed and neither entry is
  lost; the one that gets the lock first comes first. There is no revision, because an entry never depends on the ones before it. A new number
  above `Number.MAX_SAFE_INTEGER` gives `storage`. The result is `ok` with `null`.
- `add` opens no stored document, so it also works when `list` gives `storage`. Nothing is lost by that: the entries stay as they are, and `list` goes
  on giving `storage`. A caller reads before it adds, as for §Import data.
- The same document added twice is two entries. After a `storage` result nothing has been added, so the caller can add the document again.
- There is no size limit beyond SQLite's own. Returned values are fresh on every call.
- Other `RepositoryError` kinds never occur here. Storage errors, and every call after `close()`, give `storage`.
- The calls do not log. No error carries a loan id, a number or any part of a document.

<a id="investment-entries"></a>

### Investment entries

The entries that the user of the app makes about funds: a fund, an opening, a movement or a value (T137, ADR 0023). `src/investments/SPEC.md`
§ Entries defines the document of one entry and which entry counts for a key: the one that was added last. So the store only adds entries and returns
them in the order in which they were added. It follows §Loan balances, with two differences: there is one series for all funds, and one call can
add several entries. Store may not import `investments`; a document is opaque JSON here.

```ts
import type { MoneyResult } from "../core/index.js";

/** The entries about all funds, in one series. Entries are only added. Each call is atomic; documents are encrypted at rest. */
export type InvestmentEntryRepository = {
  /** Every document, in the order in which they were added; `[]` when there is none. */
  list(): Promise<MoneyResult<readonly unknown[], RepositoryError>>;
  /** Adds the documents after all others, in the order given: all of them or none. */
  add(documents: readonly unknown[]): Promise<MoneyResult<null, RepositoryError>>;
};

/** (T015; T061; T064; T070; T109; T128; T137 adds `investmentEntries`) An open store. Fields not shown are unchanged. */
export type Store = {
  // ...scenarios, pushedLists, imports, consents, sentAlerts, loanBalances and close, unchanged...
  readonly investmentEntries: InvestmentEntryRepository;
};
```

`src/store/index.ts` also exports the type `InvestmentEntryRepository`. No function is added. `investmentEntries` is a required field of
`Store`, as `loanBalances` is.

#### Rules

**Schema** (migration 7, T137). `SUPPORTED_SCHEMA_VERSION` becomes 7. Stores at versions 1 to 6 are migrated when they are opened, by the
rules of §Scenarios ("Open", step 6); what they hold stays as it is.

```sql
CREATE TABLE investment_entries (
  number INTEGER PRIMARY KEY CHECK (number >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
```

**What is plain text**: only the number of the entry, which gives the order. The kind of the entry, the ids, names, groups, days and amounts are
only in the sealed document, because no query needs them. The file therefore shows how many entries there are and how long each document is, but
not how many funds there are, which entries belong together or what they say (ADR 0011; §Open questions).

**Numbers.** The store gives each entry a number: 1 for the first one, then the highest one plus 1, over all funds. The documents of one call get
numbers that follow each other, in the order of the array. No call removes or replaces an entry, so the numbers are 1, 2, 3, … without
gaps. They stay inside the store: no result carries one.

**Encryption.** As in §Encryption, with the subkey info `"finance-store/investment-entry/v1"` and the associated data
`"investment-entry\0" + number` (number in decimal). Each entry is sealed on its own, with its own nonce, also when several are added in one call. The
sealed text is the JSON of the document. A blob that is copied to another number therefore fails to open.

**Arguments** (programmer errors: the promise rejects with `TypeError`, nothing is read or written, and the message names `documents` only).
`documents` is an array, and `JSON.stringify` can write each element, as in §Scenarios ("Arguments", rule 4). So `undefined` as an element is refused,
and so is a hole in the array. One wrong element refuses the whole call. All elements are serialised before the database is used and before
the call returns its promise, so a later change to the array or to a document never reaches the store. Any JSON value is allowed, also `null`:
whether it is a valid entry is checked by `src/investments` when it reads.

**Calls.** Each call is one SQLite transaction (`BEGIN IMMEDIATE` for `add`, a plain read for `list`).

- `list`: the documents ascending by number, as numbers and not as text (2 comes before 10). The whole call gives `storage` when one document fails to
  open or to parse, or when the numbers of the rows are not exactly 1, 2, 3, … up to the number of rows. An entry that is missing or cannot be read
  could be the one that counts, so it is never skipped, and one bad entry stops the list for every fund.
- `add`: takes the write lock before it reads the highest number, so two callers that add at the same time both succeed and no entry is lost. The
  documents of one call stay together: those of another call come before or after all of them, never in between. There is no revision, because
  an entry that was checked against an older list is still accepted by `src/investments` when others were added in between. The result is
  `ok` with `null`.
- **All or none**: when one entry cannot be stored, the transaction is rolled back and none of the call is stored. A number above
  `Number.MAX_SAFE_INTEGER` for any of the documents gives `storage`. Another call never sees a part of the documents.
- An empty array is allowed and adds nothing: a file can hold only entries that are stored already. It is a call like any other, so it gives
  `storage` when the write lock cannot be had or the store is closed.
- `add` opens no stored document, so it also works when `list` gives `storage`. Nothing is lost by that: the entries stay as they are, and `list` goes
  on giving `storage`. A caller reads before it adds, as for §Import data.
- The same document added twice, in one call or in two, is two entries. After a `storage` result nothing has been added, so the caller can add
  the same documents again.
- There is no limit on the number of documents or their size beyond SQLite's own. Returned values are fresh on every call.
- Other `RepositoryError` kinds never occur here. Storage errors, and every call after `close()`, give `storage`.
- The calls do not log. No error carries a number, a count, a position in the array or any part of a document.

<a id="backup"></a>

### Backup

One encrypted copy of the whole store file, written to a directory that the caller names (T115, ADR 0022). The documents in the store
are sealed already, but account ids, bank ids, days, revisions and row counts are plain text there (ADR 0011). So the copy is sealed as a
whole, with a backup key of its own. §Restore makes a store from it again (T116).

```ts
import type { MoneyResult } from "../core/index.js";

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
        | "same-key" | "directory-missing" | "store-missing" | "store-unreadable" | "not-a-store" | "store-too-large"
        | "wrong-key" | "damaged" | "already-exists" | "write-failed";
    }
  | { readonly kind: "schema-too-new"; readonly found: number; readonly supported: number };

/** Writes one encrypted copy of the store file to `backupDir`. Never changes the store or an existing backup. */
export function writeStoreBackup(options: StoreBackupOptions): Promise<MoneyResult<StoreBackup, StoreBackupError>>;
```

`src/store/index.ts` exports the function and the three types. `Store` and `openStore` do not change, and the schema stays at its version.

#### Rules

**File format**, version 1. The file is these parts, one after the other:

| Part | Bytes | Content |
|---|---|---|
| header | 16 | the ASCII text `finance-backup`, one byte `0x00`, and the format version `0x01` |
| nonce | 12 | fresh from `randomBytes` for each backup |
| ciphertext | size of the store | the SQLite database of the store, sealed with AES-256-GCM |
| tag | 16 | the GCM tag |

The key is a subkey of the backup key: HKDF-SHA256 with an empty salt, 32 bytes and the info `"finance-store/backup/v1"`, as in
§Encryption. The associated data is the whole header. The file is therefore 44 bytes larger than the store, and it shows its size, its
name and that it is a backup, but nothing else. A later form of the file gets another version byte.

**File name**: `store-backup-<YYYYMMDD>T<HHMMSS>Z.enc`, from `now` in UTC. Parts of a second are cut off. So the names sort in the order
of time. The time is only in the name, and nothing seals the name.

**Two keys.** The backup key alone opens the file but no document in it. A restored store still needs the store key. The file holds neither
key, and the app cannot get back a lost one. So the user of the app must keep both keys, in another place than the backups.

**Arguments** (programmer errors: the promise rejects with `RangeError`, no disk is touched, and the message names the argument only), in
this order: `storePath` and then `backupDir` absolute with no `..` segment; `storeKey` and then `backupKey` a `Uint8Array` of length 32;
`now` a valid `Date` in the UTC years 1970 to 9999; `busyTimeoutMs` an integer from 0 to 2147483647; `maxStoreBytes` an integer from 1 to
1073741824 (1 GiB, a named technical constant in `src/store`, because the copy is held in memory; not config and not a fact).
The arguments are read before the function first waits, so the caller may overwrite its key buffers as soon as the call has returned its
promise. The function does not change them.

**Steps**, in this order. The first one that fails gives the result.

1. The two keys have the same bytes: `same-key`. No disk is touched. This is a result and not an exception, because two secret files with
   the same content are a mistake in the setup and not in the code.
2. `backupDir` is looked at; a symbolic link is followed. Nothing there (`ENOENT`), or something that is not a directory: `directory-missing`.
   Any other error: `write-failed`. The directory is never created: when a disk is not mounted, the backup would otherwise land in the wrong place
   without an error. Its mode is neither checked nor changed.
3. `storePath` is looked at; a symbolic link is followed, as `openStore` does. Nothing there (`ENOENT`): `store-missing`. Anything but a
   regular file, or any other error: `store-unreadable`. So a named pipe never blocks the call.
4. The store is opened with SQLite, read-only and with the busy timeout, and read in one read transaction. Any SQLite error in this step
   that is not named below gives `store-unreadable`: a lock that lasts longer than the timeout, an I/O error, or a file that is no database.
   1. `user_version` below 1: `not-a-store`. Above `SUPPORTED_SCHEMA_VERSION`: `schema-too-new`, with `found` and `supported`.
   2. The number of pages times the page size is above `maxStoreBytes`: `store-too-large`. Exactly `maxStoreBytes` is accepted.
   3. No table `store_meta` or no `key-check` row: `not-a-store`. A `key-check` that does not open with `storeKey`: `wrong-key`.
   4. The store itself is checked with SQLite's `PRAGMA integrity_check`, before the copy is made (see "Pages that cannot be read"). The single
      row `ok` lets the call go on. A report that names a page that could not be read gives `store-unreadable`, also when it names other faults.
      Any other report, or SQLite's error for a malformed database, gives `damaged`.
   5. The whole database is copied to memory. The copy is one state of the store, also when another connection writes: it holds
      each committed transaction completely or not at all, and nothing that is not committed.
5. The connection is closed before anything is sealed or written, so a slow disk never keeps a lock on the store.
6. The copy is checked too, with the same `PRAGMA integrity_check`, in memory. Anything but the single row `ok`, or an error, gives `damaged`.
   The copy that is checked is the one that is sealed.
7. The copy is sealed and written to a new temporary file in `backupDir`, with flag `wx` and mode `0o600`. Its name is a dot, the name of
   the backup without `.enc`, and `.tmp`. When something with that name exists, the result is `already-exists` and it stays as it is:
   another call is writing the same backup, or was stopped while it did.
8. When anything has the final name, a symbolic link without a target included: `already-exists`. Otherwise the temporary file, complete
   and flushed, is renamed to the final name. Then the directory is flushed too; an error of that flush is ignored, because some file
   systems do not support it [L].
9. Any other file-system error in steps 7 and 8 gives `write-failed`. After an error, the temporary file that this call created is removed;
   no other file is.

**Pages that cannot be read** (T123 describes what T115 built). No backup lacks a page in use because the disk could not read it.

- `serialize()`, which makes the copy, puts zeros in the place of a page that it cannot read, and gives no error [V]. When that is the last
  page of a long document, the check of the copy (step 6) does not see it [V]. So the check of the store (step 4.4) comes first: it reads
  every page in use [L] and names one that it cannot read [V].
- The page cache of the connection is made larger than the store before that check. The copy then takes every page in use from the cache, and a
  read error that starts after the check changes nothing in it. With a smaller cache, SQLite drops pages and reads them again for the copy [V].
- An unreadable page is recognised by the text of SQLite's report. If a later version words it in another way, or if so many other faults come
  first that the report ends before it, the result is `damaged`. That is no backup either.
- Exception: a free page is a page of the file that holds nothing in use. When one cannot be read, it is copied as zeros and the call gives `ok`
  [V]. This loses no data in use: a free page holds no current row or document, only remains of replaced or deleted ones [L]. SQLite keeps the list
  of free pages in some of them and reads those for the check, so a read error there gives `store-unreadable` [L].
- Not noticed: wrong bytes inside a sealed document that the disk gives without an error. The check looks at how the pages fit together and not at
  what a document says, and no document is opened for a backup [L].

**The store stays as it is.**

- No outcome changes the store file, creates one, migrates one or adds a file next to it. An older schema version is copied as it is.
- When a command was killed in the middle of a write, SQLite has to roll its journal back first, and a read-only connection cannot do that.
  The result is then `store-unreadable`, until a command that opens the store with `openStore` has repaired it [L].
- The code opens the store file through SQLite only. When a process closes another descriptor of the same file, it loses the locks that
  SQLite holds there [L], so a store that is open in the same process would no longer be protected.

**What a backup also holds**: free pages of the store, with sealed blobs of documents that were replaced or deleted; a free page that cannot be
read is zeros there. No document is opened for a backup, so one that cannot be opened is copied without an error.

**Errors and logs.** The function does not log. No error or message carries a path, a key, a file name, a time or a library message.
The memory needed is a few times the size of the store. While the copy is made, the page cache holds the store once more, so up to
`maxStoreBytes` beside the copy; it is freed when the connection is closed (step 5), before the copy is checked [L]. The event loop is blocked
while the store is checked and the copy is made, checked and sealed.

<a id="restore"></a>

### Restore

Makes a store file from a backup of §Backup, at a path where no store exists (T116). The whole backup is checked before anything gets that
name, so a wrong key, a changed file or a file that was cut off leaves nothing behind. A restore never replaces, moves or deletes a file: the
user of the app moves an old store away by hand first, together with its journal file when there is one.

```ts
import type { MoneyResult } from "../core/index.js";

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
        | "same-key" | "directory-missing" | "already-exists" | "journal-exists"
        | "backup-missing" | "backup-unreadable" | "backup-too-large" | "not-a-backup" | "backup-not-opened"
        | "not-a-store" | "wrong-store-key" | "damaged" | "write-failed";
    }
  | { readonly kind: "format-too-new"; readonly found: number; readonly supported: number }
  | { readonly kind: "schema-too-new"; readonly found: number; readonly supported: number };

/** Makes the store file `storePath` from a backup. Never replaces a file and never changes the backup. */
export function restoreStoreBackup(options: StoreRestoreOptions): Promise<MoneyResult<StoreRestore, StoreRestoreError>>;
```

`src/store/index.ts` exports the function and the three types. `Store`, `openStore`, `writeStoreBackup`, the file format and the schema do not
change.

#### Rules

**Arguments** (programmer errors: the promise rejects with `RangeError`, no disk is touched, and the message names the argument only), in
this order: `backupPath` and then `storePath` absolute with no `..` segment; `backupKey` and then `storeKey` a `Uint8Array` of length 32;
`maxStoreBytes` an integer from 1 to 1073741824, the same constant as in §Backup. The arguments are read before the function first waits, so
the caller may overwrite its key buffers as soon as the call has returned its promise. The function does not change them.

**Steps**, in this order. The first one that fails gives the result.

1. The two keys have the same bytes: `same-key`. No disk is touched. `writeStoreBackup` refuses such keys too, so no backup has them.
2. The directory of `storePath` is looked at; a symbolic link is followed. Nothing there (`ENOENT`), or something that is not a directory:
   `directory-missing`. Any other error: `write-failed`. The directory is never created, for the reason in §Backup, step 2, although `openStore`
   does create it.
3. `storePath` is looked at, and a symbolic link there is not followed. Anything with that name, a symbolic link without a target included:
   `already-exists`. Then the names that SQLite gives to the journals of that store are looked at in the same way: `storePath` followed by
   `-journal`, `-wal` or `-shm`. Anything with one of them: `journal-exists`, because SQLite could apply an old journal to the restored store [L].
   An error other than `ENOENT` in this step: `write-failed`. Nothing at these names is opened, changed or removed.
4. The backup file is opened and read by the rules of the baseline file (§Scenarios, "Baseline", 1 and 2): no symbolic link as the last part of
   the path, a regular file only, and no wait for a named pipe. `ENOENT`: `backup-missing`. A file larger than `maxStoreBytes` + 44 bytes, also
   when it grew while it was read: `backup-too-large`, and no more than one byte above that size is read. Exactly that size is accepted. Any
   other error or kind of file: `backup-unreadable`. The file is closed before the next step.
5. The header is checked. Fewer than 16 bytes, other first 15 bytes than in §Backup, or the format version 0: `not-a-backup`. A format version
   above 1: `format-too-new`, with `found` and `supported` (1).
6. The rest is opened with the subkey of `backupKey`, as §Backup seals it. Fewer than 44 bytes in the file, or a tag that does not verify:
   `backup-not-opened`. The cause is another backup key, or a file that was changed or cut off; AES-GCM cannot tell these apart [L]. Nothing of
   the content is used before the tag has verified.
7. The content is checked in memory, with SQLite:
   1. It is empty, `user_version` cannot be read from it, or `user_version` is below 1: `not-a-store`. Above `SUPPORTED_SCHEMA_VERSION`:
      `schema-too-new`, with `found` and `supported`.
   2. No table `store_meta` or no `key-check` row: `not-a-store`. A `key-check` that does not open with `storeKey`: `wrong-store-key`.
   3. `PRAGMA integrity_check` gives anything but the single row `ok`: `damaged`. Any other SQLite error in 2 and 3 gives `damaged` too.
8. The same bytes that were checked are written to a new temporary file in the directory of `storePath`, with flag `wx`, mode `0o600` and a
   random name `.store-restore-<16 hex digits>.tmp`. The file is flushed and closed.
9. The temporary file gets the name `storePath` as a hard link, and then its temporary name is removed. A link, unlike a rename, fails when
   something has the name already, so a file that appeared since step 3 is never replaced: `already-exists`. Then the directory is flushed. An
   error of that flush, or of removing the temporary name after the link was made, is ignored: the store is complete.
10. Any other file-system error in steps 8 and 9 gives `write-failed`; that includes a file system without hard links. After an error, the
    temporary file that this call created is removed; no other file is.

So the name `storePath` never shows a store that is incomplete or not checked, and another command can open it as soon as it is there.

**What is restored.** The new file is byte for byte the database in the backup, at its own schema version. An older version is not migrated here:
the next `openStore` does that, as with any older store. No document is opened, so one that cannot be opened is restored without an error, as
§Backup copies it. Ids, days and revisions are plain text in the new file, as in every store (ADR 0011).

**What an older store means.** A restored store does not know what happened after the backup was written. What follows from the other
sections and SPECs, for the command and the guide that will warn about it; this function changes and reports none of it:

- Import: the next import starts at the older `importedTo` and fetches the days since then, as after a long stop (`src/ingest/SPEC.md`). A bank
  may not give days that far back [?]. The fetches made since the backup are not counted, so more may be tried on that day than the
  daily limit [L].
- Pushed lists: an entry that was pushed after the backup and then deleted by the user in Actual is created again [L]. An entry of a pending item
  that the restored store never had stays in Actual, also beside the entry of its booking [L].
- Consents: a consent that was given or renewed after the backup is unknown. The consent in the store may have ended, and the app cannot end the
  newer session, because its id is lost (ADR 0020) [L].
- Sent alerts: alerts that were sent after the backup can be sent again [L].
- Scenarios: changes made after the backup are gone.
- Loan balances (T128): entries that were added after the backup are gone, a correction or withdrawal among them, so an older balance can count
  again. The user of the app enters them again. The restore command does not print this point yet (§Out of scope, T128).
- Investment entries (T137): the same holds for them. A purchase, a sale or a value that was added after the backup is gone, and a corrected or
  withdrawn entry can count again. The restore command does not print this point yet (§Out of scope, T137).

**Errors and logs.** The function does not log. No error or message carries a path, a key, a file name or a library message. The memory needed
is a few times the size of the store, and the event loop may be blocked during the call.

## Acceptance criteria

### Withholding tables (T009)

Tests use synthetic table text (T003 fixtures), zipped in the test with `node:zlib`, temporary
directories, and a fake `FetchLike`. No test touches the network or the real file.

Exports and boundaries
- [ ] `src/store/index.ts` exports the Withholding tables names above (types and functions).
- [ ] `src/store` imports only `src/core/index.ts`, `src/config/index.ts` and `node:` built-ins
      (no `facts`, no `tax`, no new dependency); it uses the network only through `options.fetch`
      (no global `fetch`, `http`, `https` or `net`) (boundaries test).

Arguments
- [ ] `withholdingTablesPath("/d", 2026)` returns `/d/withholding-tables-2026.zip` (joined with
      `node:path`).
- [ ] A relative `dir`, or one with a `..` segment, gives `invalid-dir` for load and fetch.
- [ ] Each bad `source` field gives `invalid-source` naming that field: year 1999, 2101 or 2026.5;
      an `http:` URL, a URL with a user name, an unparsable URL; a digest that is 63 characters long,
      in upper case or not hex; size 0, −1, 1.5 or 2^53; an entry name that is empty or contains `/`,
      `\` or NUL. With two bad fields, the first in type order is named.
- [ ] `timeoutMs` 0 or `maxRedirects` −1 throws `RangeError`.

Verification (`verifyWithholdingZip`)
- [ ] A synthetic zip whose sizes and digests are pinned in `source` returns `ok: true` with text equal
      to the synthetic table text, for a deflate entry and for a stored entry.
- [ ] The returned text, passed to `parseWithholdingTables(text, 2026)`, parses with `ok: true`.
- [ ] One byte more, one byte less, or `zipBytes` off by one gives `size-mismatch` part `zip` with
      `expected` and `actual`.
- [ ] One flipped byte at any position (same length) gives `checksum-mismatch` part `zip`, with
      `actual` the SHA-256 of the given bytes.
- [ ] With `source` pinned to the bad zip's own size and digest: two entries give `entry-count`; zero
      entries give `entry-count`; a different entry name gives `entry-name`; the encryption flag gives
      `encrypted`; method 12 gives `method`; a zip64 marker gives `zip64`; no end record gives
      `no-end-record`; corrupt deflate data gives `inflate`.
- [ ] A declared uncompressed size ≠ `entryBytes` gives `size-mismatch` part `entry`. A deflate
      stream that inflates beyond `entryBytes` gives an error (`size-mismatch` part `entry` or
      `bad-zip` `inflate`) without allocating more than `entryBytes` of output.
- [ ] A correct zip with `entrySha256` of different text gives `checksum-mismatch` part `entry`.

Load
- [ ] A verified zip at `withholdingTablesPath(dir, year)` loads with `ok: true` and the entry's text.
- [ ] No file gives `{ kind: "missing", year, path }`. A directory at the path gives `unreadable`.
- [ ] A stored file with a flipped byte gives `checksum-mismatch` part `zip`; it is not deleted or
      changed.
- [ ] Load of a missing `dir` gives `missing` and does not create `dir`.
- [ ] Load never calls a fetch function, and leaves the directory listing, file contents and file
      modification times unchanged, for success and for every error above.

Fetch
- [ ] Into an empty temporary `dir`, a fake fetch that returns 200 with the synthetic zip gives
      `{ status: "fetched", path }`. The file at `path` equals the zip byte for byte, and a following
      load returns `ok: true`.
- [ ] A `dir` that does not exist is created with mode `0o700`; the stored file has mode `0o600`
      (POSIX only; skipped on Windows).
- [ ] With a valid file already present, fetch returns `already-present` and the fake fetch is
      called zero times.
- [ ] With an invalid file present (a flipped byte), fetch downloads and replaces it with the valid
      zip and returns `fetched`.
- [ ] The request is `GET` to `source.url` with `redirect: "manual"`, a `user-agent` header, and no
      other header.
- [ ] A 302 to an `https:` URL on the same host is followed; the second request goes to the resolved
      location. A relative location resolves against the current URL.
- [ ] A redirect to another host gives `redirect-refused` `host`. One to `http:` gives `scheme`. One
      without `location` gives `no-location`. One redirect more than `maxRedirects` gives `too-many`.
      With `maxRedirects` 0, any redirect gives `too-many`.
- [ ] A final 404 or 500 gives `http-status` with that status.
- [ ] A fake fetch that rejects gives `network`. One that never resolves gives `timeout` after
      `timeoutMs` (fake timers). A body stream that stalls after the headers also gives `timeout`.
- [ ] `content-length` above `zipBytes` gives `size-mismatch` without reading the body. A body that
      streams past `zipBytes` (no `content-length`) is cancelled: no further chunk is pulled after the
      one that crosses `zipBytes`. A short body gives `size-mismatch`.
- [ ] A downloaded zip with the wrong digest, or a bad entry, gives the verification error, and no file
      is written.
- [ ] After every failed fetch, the target path is absent if it was absent before, or byte-identical
      to before, and no temporary file is left in `dir`.
- [ ] A write error (`dir` is read-only, or a file stands where `dir` should be) gives `write-failed`
      with no temporary file left (POSIX only; skipped when the test runs as root).

Errors and logs
- [ ] For every error case above, `JSON.stringify(error)` contains none of: the response body, header
      values other than `content-length`, the synthetic table text, or the message of a thrown library
      error (checked with distinctive synthetic markers).
- [ ] The table functions write nothing to `console` (spied in every test above).

Config (src/config, T009 change)
- [ ] `store.tables_dir` is optional. When present it must be an absolute path (it starts with `/`)
      with no `..` segment; a relative path, `..`, an empty string or a non-string is rejected with
      `invalid-schema` at `store.tables_dir`.
- [ ] `config/example.json` carries `store.tables_dir` with a synthetic value and still loads with
      `ok: true`; a config without it also loads.

Facts (data, T009)
- [ ] `data/facts.json` has the facts `tax.text_tables.2026.zip_sha256`, `.zip_bytes`, `.entry_name`,
      `.entry_sha256` and `.entry_bytes`, and `pnpm check` passes. They are placeholders (`?`)
      until the owner runs `pnpm task facts`. The tests phase checks only that the ids exist; the
      values are not asserted.

### Scenarios, Schema and Encryption (T015)

Tests use temporary directories, synthetic documents (each with `"_synthetic": true`) and synthetic
keys. No test reads the instance config, a real key or a real baseline.

Exports and boundaries
- [ ] S1 `src/store/index.ts` exports `openStore`, `createBaselineSource` and the types
      `ScenarioRecord`, `RepositoryError`, `ScenarioRepository`, `BaselineReadError`,
      `BaselineSource`, `OpenStoreOptions`, `StoreOpenError`, `Store`, `BaselineSourceOptions`.
- [ ] S2 A type-level test in `src/store` declares the five port types copied from
      `src/planner-web/SPEC.md` § Local server and checks that each is mutually assignable with
      store's export of the same name. The test imports nothing from `planner` or `planner-web`.
- [ ] S3 The boundaries test still passes: `src/store` imports only `src/core/index.ts`,
      `src/config/index.ts` and `node:` built-ins (now including `node:sqlite`); no `planner` or
      `planner-web` import, no new dependency in `package.json`.

Arguments
- [ ] S4 `openStore` rejects with `RangeError`, and creates no file or directory, for: a relative
      path; a path with a `..` segment; a key of 31 or 33 bytes; a key that is not a `Uint8Array`;
      `busyTimeoutMs` −1, 1.5 or 2^53; `maxScenarioBytes` 0, −1 or 1.5. Amended in T076: also for
      `busyTimeoutMs` 2147483648, while `openStore` with 2147483647 gives `ok: true`.
- [ ] S5 `createBaselineSource` throws `RangeError` synchronously for a relative path, a `..`
      segment, or `maxBytes` 0, −1, 1.5 or 2^53, and touches no disk.
- [ ] S6 Each repository method rejects with `RangeError` for the ids `""`, `"Scn-1"`, `"-a"`,
      `"a/b"`, `"a b"` and a 65-character id, and (`update`, `remove`) for revisions 0, −1, 1.5, `NaN`
      and 2^53. The stored rows are unchanged afterwards.
- [ ] S7 `create` and `update` reject with `TypeError` for the documents `undefined`, a function, a
      cyclic object and `1n`, and nothing is written. `{ a: undefined, b: 1 }` is stored and read
      back as `{ b: 1 }`.
- [ ] S8 No thrown message contains the bad value (checked with distinctive synthetic markers in the
      id, the path and the document).

Open, schema and encryption
- [ ] S9 Opening a path whose directory does not exist creates the directory with mode `0o700` and
      the file with mode `0o600`; `user_version` is 1, and the tables `store_meta` and `scenarios`
      and the `key-check` row exist (POSIX only). Amended in T061 (PL2): `user_version` is 2, and the
      table `pushed_lists` exists too. Amended in T065 (IM2): `user_version` is 3, and the five tables
      of migration 3 exist too. Amended in T071 (CO2): `user_version` is 4, and the table
      `bank_consents` exists too. Amended in T109 (SA2): `user_version` is 5, and the table
      `sent_alerts` exists too. Amended in T128 (LB2): `user_version` is 6, and the table
      `loan_balances` exists too. Amended in T137 (IS2): `user_version` is 7, and the table
      `investment_entries` exists too.
- [ ] S10 An existing directory with mode `0o750` and an existing store file with mode `0o640` keep
      their modes after open (POSIX only).
- [ ] S11 Closing and reopening with the same key gives `ok: true`, and the earlier scenarios are
      there. Reopening with another 32-byte key gives `wrong-key`, and the file bytes are unchanged.
- [ ] S12 A database with `user_version` 2 gives `{ kind: "schema-too-new", found: 2, supported: 1 }`
      and the file bytes are unchanged. Amended in T061 (PL2): `user_version` 3 gives `found: 3,
      supported: 2`. Amended in T065 (IM2): `user_version` 4 gives `found: 4, supported: 3`.
      Amended in T071 (CO2): `user_version` 5 gives `found: 5, supported: 4`.
      Amended in T109 (SA2): `user_version` 6 gives `found: 6, supported: 5`.
      Amended in T128 (LB2): `user_version` 7 gives `found: 7, supported: 6`.
      Amended in T137 (IS2): `user_version` 8 gives `found: 8, supported: 7`.
- [ ] S13 A database with `user_version` 0 that holds any table gives `corrupt` `unknown-tables`. A
      version-1 database without the `key-check` row gives `corrupt` `missing-key-check`. Neither is
      changed.
- [ ] S14 A file of synthetic non-SQLite bytes, a directory at the path, and a parent path that is a
      file each give `open-failed`.
- [ ] S15 After writing a document holding a distinctive marker string, no file in the store
      directory (including any journal file, checked after each call returns) contains the marker as
      UTF-8, nor the key bytes.
- [ ] S16 A stored blob starts with `0x01`, is 29 bytes longer than the JSON text, and two saves of
      the same document (create, then update with the same document) store different blobs.
- [ ] S17 A blob copied in the test to another row (other id), or a row whose revision is changed by
      the test without re-sealing, gives `storage` from `get` and from `list`. So does a blob with one
      flipped byte, a format byte `0x02`, or a length of 28 bytes.
- [ ] S18 The caller zeroes its key buffer after `openStore` resolves; create, get and reopen with a
      fresh copy of the original key still work.

Repository behaviour
- [ ] S19 `list` on a new store gives `ok: true` with `[]`.
- [ ] S20 `create` gives `{ id, revision: 1, document }` with the document deep-equal to the input; a
      second `create` with the same id gives `already-exists` and leaves the first document.
- [ ] S21 `update` with the stored revision gives revision + 1 and the new document; with any other
      revision it gives `revision-conflict` and `get` still returns the old revision and document.
- [ ] S22 `update` and `remove` of a missing id give `not-found`; `get` of a missing id gives
      `not-found`.
- [ ] S23 `remove` with the stored revision gives `ok: true` with `null` and the row is gone; with
      any other revision it gives `revision-conflict` and the row stays.
- [ ] S24 `list` returns every record sorted by id (e.g. ids `scn-b`, `scn-a`, `scn-c` created in
      that order come back `scn-a`, `scn-b`, `scn-c`).
- [ ] S25 A document whose JSON text is exactly `maxScenarioBytes` UTF-8 bytes (with multi-byte
      characters) is stored; one byte more gives `storage` and nothing is written, for create and
      update.
- [ ] S26 `update` on a row whose stored revision is `Number.MAX_SAFE_INTEGER` (set by the test)
      gives `storage` and leaves the row unchanged.
- [ ] S27 Mutating a returned document, or the input document after `create` resolves, does not
      change the next `get`.
- [ ] S28 After `close()`, every repository method gives `storage`; a second `close()` does not
      throw.
- [ ] S29 Two stores opened on the same file: an update through one is seen by `get` through the
      other; an update with the old revision through the second then gives `revision-conflict`.
- [ ] S30 While another connection holds a write lock (`BEGIN IMMEDIATE` in the test), a write
      with `busyTimeoutMs` 0 gives `storage`, and the row is unchanged after the lock is released.

Baseline
- [ ] S31 A file holding a synthetic JSON document gives `ok: true` with a deep-equal value; with a
      leading UTF-8 BOM, the same value.
- [ ] S32 No file gives `missing`. A missing parent directory gives `missing`.
- [ ] S33 A directory at the path, a symbolic link at the path (to a valid file, and dangling), and
      a file whose size is `maxBytes + 1` give `unreadable`. A file of exactly `maxBytes` is read.
      A file without read permission gives `unreadable` (POSIX only; skipped as root). Amended in T076:
      a named pipe at the path that nobody writes to gives `unreadable` without waiting for a writer,
      and the pipe is still there afterwards (POSIX only).
- [ ] S34 An empty file, `{`, a file of invalid UTF-8 bytes, and a BOM alone give `invalid-json`.
- [ ] S35 Changing the file between two calls of the same source gives the new value on the second
      call.
- [ ] S36 For success and every error above, the directory listing, file contents, modes and
      modification times are unchanged after the call, and the parent directory is never created.

Errors and logs
- [ ] S37 For every error case above, `JSON.stringify(error)` contains only the fields of the types
      in § Scenarios, and none of the synthetic markers (document, path, key).
- [ ] S38 The functions in § Scenarios write nothing to `console` (spied in every test above).

Facts (data, T015)
- [ ] S39 `data/facts.json` has the placeholder fact `node.sqlite.stability` and `pnpm check`
      passes. The tests phase checks only that the id exists.

### Access link file (T032)

- [ ] AL1 `createAccessLinkFile` and the types `AccessLinkFile` and `AccessLinkFileError` are exported
      from `src/store/index.ts`. Creating the object touches no disk.
- [ ] AL2 `write` creates the file with mode `0o600` and exactly the link and `\n` as content. A missing
      parent directory is created with mode `0o700`. No other file is left in the directory.
- [ ] AL3 A second `write`, and a `write` over a link left by an earlier process, replace the content.
      The result has mode `0o600` also when the old file had mode `0o644`.
- [ ] AL4 With another text, an empty file, a link followed by more text, a symbolic link (also one to a
      valid link file), a directory or a named pipe at the path, `write` gives `not-replaceable` and what
      was there is unchanged.
- [ ] AL5 In a directory without write permission, `write` gives `io-failed` and the old file is
      unchanged (skipped as root).
- [ ] AL6 `remove` after `write` deletes the file. Before any `write`, with the file already gone, or with
      another valid link in it, `remove` gives `ok: true` and changes nothing.
- [ ] AL7 A relative path, a path with `..`, and a link with another host, scheme, path or token length
      each throw `RangeError`. No thrown message and no error contains the path or the link.

### Pushed lists (T061)

Tests use temporary directories, synthetic ids and synthetic keys, as for T015. T061 amends S1, S9 and S12 and the
Scenarios examples 1 and 13, because the schema version is now 2. The test-writer of T061 updates the tests of those
criteria, and every test that sets a version above the supported one uses 3. The implementer changes no test.

- [ ] PL1 `src/store/index.ts` also exports the type `PushedListRepository`, and an open store has `pushedLists`. S1
      to S3 still hold with this addition.
- [ ] PL2 A new store has `user_version` 2 and exactly the tables `store_meta`, `scenarios` and `pushed_lists`
      (amends S9 and example 1). A version-1 store made by the test with the SQL of migration 1, its key check and one
      scenario opens with `ok`, then has `user_version` 2 and the table `pushed_lists`, and the scenario reads back
      unchanged. A database with `user_version` 3 gives `{ kind: "schema-too-new", found: 3, supported: 2 }`, and its
      file bytes are unchanged (amends S12 and example 13). A version-1 store that already holds a table
      `pushed_lists` gives `open-failed`, and its `user_version` stays 1. Amended in T065 (IM2): the new store and the
      migrated one have `user_version` 3 and also the five tables of migration 3, and the version that is too new is 4,
      with `supported: 3`. Amended in T071 (CO2): they have `user_version` 4 and also the table `bank_consents`, and the
      version that is too new is 5, with `supported: 4`. Amended in T109 (SA2): they have `user_version` 5 and also the
      table `sent_alerts`, and the version that is too new is 6, with `supported: 5`. Amended in T128 (LB2): they have
      `user_version` 6 and also the table `loan_balances`, and the version that is too new is 7, with `supported: 6`.
      Amended in T137 (IS2): they have `user_version` 7 and also the table `investment_entries`, and the version that is
      too new is 8, with `supported: 7`.
- [ ] PL3 `get` and `save` behave as in the Pushed lists examples: `[]` without a row; the saved ids for the same
      pair; `[]` for another Actual account id; `save` replaces, also with another Actual account id and with `[]`;
      saving one account leaves another account's list unchanged; a list is still there after closing and reopening
      with the same key. Mutating a returned array, or the input array after `save` resolves, does not change what is
      stored.
- [ ] PL4 After saving a list whose ids and Actual account id hold distinctive markers, no file in the store
      directory contains a marker as UTF-8, nor the key bytes. Two saves of the same list store different blobs. A
      blob copied in the test to another account id, a blob with one flipped byte, and a document sealed by the test
      that has an extra key, ids out of order, a repeated id or an empty `actualAccountId` each give `storage` from
      `get`.
- [ ] PL5 `get` and `save` reject with `RangeError`, and nothing is written, for: the account ids `""`, `"Acc-1"`,
      `"-a"` and `"a b"`; an Actual account id `""` or a number; `ids` that are not an array, hold a number, are out of
      order (`["r2", "r1"]`) or repeat an id (`["r1", "r1"]`). No thrown message holds a marker from an argument.
      After `close()`, both give `storage`.
- [ ] PL6 Every Pushed lists example below passes as a test; every fixture carries `"_synthetic": true` where it has
      a place for it.

### Import data (T064)

Specified by T064, checked against the code and built by T065. Tests use temporary directories, synthetic documents and
synthetic keys. The schema version becomes 3, which amends S1, S9, S12, PL1, PL2 and Scenarios examples 1 and 13. The
test-writer of T065 updates the tests of those criteria, and every test that sets a version above the supported one
uses 4. The implementer changes no test.

- [ ] IM1 `src/store/index.ts` also exports the four types of §Import data, and an open store has `imports`. The other
      repositories behave as before.
- [ ] IM2 A new store has `user_version` 3 and exactly the tables of migrations 1, 2 and 3. A version-1 and a version-2
      store made by the test, holding a scenario and (version 2) a pushed list, open with `ok` at `user_version` 3, and
      both read back unchanged. `user_version` 4 gives `{ kind: "schema-too-new", found: 4, supported: 3 }` with the
      file bytes unchanged. A version-2 store that already holds a table `balances` gives `open-failed`, stays at
      version 2 and gets none of the other new tables. A version-2 store opened with another key gives `wrong-key`, and
      its file bytes are unchanged. Amended in T071 (CO2): the new store and the migrated ones have `user_version` 4 and
      also the table `bank_consents`, and the version that is too new is 5, with `supported: 4`. Amended in T109 (SA2):
      they have `user_version` 5 and also the table `sent_alerts`, and the version that is too new is 6, with
      `supported: 5`. Amended in T128 (LB2): they have `user_version` 6 and also the table `loan_balances`, and the version
      that is too new is 7, with `supported: 6`. Amended in T137 (IS2): they have `user_version` 7 and also the table
      `investment_entries`, and the version that is too new is 8, with `supported: 7`.
- [ ] IM3 `commit` and the reads behave as in the Import data examples, also after closing and reopening. Changes to one
      account never change what another account's reads return, also when both use the same record id, numbers and day.
      Changing a returned value, or an argument after `commit` resolves, does not change what is stored.
- [ ] IM4 A `commit` that fails with `revision-conflict`, `already-exists` or `not-found` changes no row of any table,
      also when the failing change comes after valid ones in the same call. Of two commits with the same `revision`, made
      through two open stores on one file, exactly one succeeds and the other gives `revision-conflict`. When the test
      has set the stored revision or the highest event number to `Number.MAX_SAFE_INTEGER`, a commit that needs the next
      one gives `storage` and changes no row. So does a commit with `busyTimeoutMs` 0 while another connection holds a
      write lock.
- [ ] IM5 After a commit whose state, record ids, records, raw response, event and balance hold distinctive markers, no
      file in the store directory contains a marker as UTF-8, nor the key bytes. A blob copied to another account,
      another record key, number or day, or (state) another revision, and a blob with one flipped byte, each give
      `storage` from the read that covers it. So does a record sealed by the test whose text has an extra key, no `id`
      or an empty `id`. Two commits of the same documents store different blobs.
- [ ] IM6 Each case under "Arguments" rejects with its error type, writes nothing, and its message holds no marker from
      an argument. With both a wrong argument and a document that cannot be written, the error is the `RangeError`. After
      `close()`, every call with valid arguments gives `storage`. No call writes to `console`. Amended in T076: the
      cases include `RangeError` for a `putRaw`, a `putBalance`, or an element of `insertRecords` or `updateRecords`,
      that is `null` or not an object, also when the element comes after a valid one.
- [ ] IM7 Every Import data example below passes as a test; every fixture carries `"_synthetic": true` where it has a
      place for it.

### Consents (T070)

Specified by T070, checked against the code and built by T071. Tests use temporary directories, synthetic documents and
synthetic keys. The schema version becomes 4, which amends S1, S9, S12, PL1, PL2, IM1, IM2 and Scenarios examples 1 and
13. The test-writer of T071 updates the tests of those criteria, and every test that sets a version above the supported
one uses 5. The implementer changes no test.

- [ ] CO1 `src/store/index.ts` also exports the types `ConsentRepository` and `ConsentRecord`, and an open store has
      `consents`. The other repositories behave as before.
- [ ] CO2 A new store has `user_version` 4 and exactly the tables of migrations 1 to 4. Stores of version 1, 2 and 3 made by
      the test, each holding what its version can hold, open with `ok` at `user_version` 4, and their contents read back
      unchanged. `user_version` 5 gives `{ kind: "schema-too-new", found: 5, supported: 4 }` with the file bytes
      unchanged. A version-3 store that already holds a table `bank_consents` gives `open-failed` and stays at version 3.
      A version-3 store opened with another key gives `wrong-key`, and its file bytes are unchanged. Amended in T109 (SA2):
      the new store and the migrated ones have `user_version` 5 and also the table `sent_alerts`, and the version that is
      too new is 6, with `supported: 5`. A store that stops at version 3 does not get the table `sent_alerts`. Amended in
      T128 (LB2): the new store and the migrated ones have `user_version` 6 and also the table `loan_balances`, and the
      version that is too new is 7, with `supported: 6`. A store that stops at version 3 does not get that table either.
      Amended in T137 (IS2): the new store and the migrated ones have `user_version` 7 and also the table
      `investment_entries`, and the version that is too new is 8, with `supported: 7`. A store that stops at version 3 does
      not get that table.
- [ ] CO3 `get`, `save` and `bankIds` behave as in the Consents examples, also after closing and reopening. Changing a
      returned value, or an argument after `save` resolves, does not change what is stored.
- [ ] CO4 Of two `save` calls with the same `revision`, made through two open stores on one file, exactly one succeeds and
      the other gives `revision-conflict`. When the test has set the stored revision to `Number.MAX_SAFE_INTEGER`, a
      `save` with it gives `storage`. So does a `save` with `busyTimeoutMs` 0 while another connection holds a write
      lock. None of these failures changes a row.
- [ ] CO5 After a `save` whose document holds distinctive markers, no file in the store directory contains a marker as
      UTF-8, nor the key bytes. A blob copied to another bank id or revision, and a blob with one flipped byte, each give
      `storage` from `get`, while `bankIds` still lists the row and `save` can still replace it. Two saves of the same
      document store different blobs. A stored blob opens in the test with the subkey and the associated data of
      §Consents, and holds the JSON text of the document.
- [ ] CO6 `get` and `save` reject with `RangeError` for the bank ids `""`, `"Bank-B"`, `"-a"`, `"a b"`, `"bank-b\n"` and a
      number, and `save` for the revisions −1, 1.5, `NaN`, 2^53 and `"1"`. `save` rejects with `TypeError` for the documents
      `undefined`, a function, a cyclic object and `1n`. With both a wrong argument and such a document, the error is the
      `RangeError`. Nothing is written, and no message holds a marker from an argument. After `close()`, every call with
      valid arguments gives `storage`. No call writes to `console`.
- [ ] CO7 Every Consents example below passes as a test; every fixture carries `"_synthetic": true` where it has a place
      for it.

### Sent alerts (T109)

Tests use temporary directories, synthetic keys of alerts and synthetic data keys. The schema version becomes 5, which amends S9,
S12, PL2, IM2, CO2, Scenarios examples 1 and 13, and CK6 of `src/check-command/SPEC.md`. The test-writer of T109 updates the
tests of those criteria, and every test that names 5 as the version that is too new uses 6. The implementer changes no test. The
approved files that change:

- `src/store/scenarios.open.test.ts`, `src/store/scenarios.repository.test.ts`, `src/store/pushed-lists.test.ts`,
  `src/store/import-data.open.test.ts` and `src/store/consents.open.test.ts`: the version, the version that is too new, and the list of
  tables. `import-data.open.test.ts` also builds the SPEC's tables from the SQL of every migration.
- `tests/helpers/import-data.ts`: the list of all tables (`ALL_TABLES`).
- `src/check-command/run.results.test.ts`: CK6 expects a row in every table, so its store gets a saved list of sent alerts too.

- [ ] SA1 `src/store/index.ts` also exports the types `SentAlertRepository` and `SentAlerts`, and an open store has `sentAlerts` with
      exactly the functions `get` and `save`. The other repositories behave as before: saving the list changes no row of another
      table, and their writes do not change the row of the list.
- [ ] SA2 A new store has `user_version` 5 and exactly the tables of migrations 1 to 5, and `sent_alerts` has the columns and the key
      of §Sent alerts and refuses an `id` other than 1 and a revision below 1. Stores of version 1, 2, 3 and 4 made by the test, each
      holding what its version can hold, open with `ok` at `user_version` 5, and no earlier row changes. `user_version` 6 gives
      `{ kind: "schema-too-new", found: 6, supported: 5 }` with the file bytes unchanged. A version-4 store that already holds a table
      `sent_alerts` gives `open-failed`, stays at version 4 and keeps its rows. A version-4 store opened with another key gives
      `wrong-key`, and its file bytes are unchanged. Amended in T128 (LB2): the new store and the migrated ones have `user_version` 6
      and also the table `loan_balances`, and the version that is too new is 7, with `supported: 6`. A store that stops at version 4
      does not get that table. Amended in T137 (IS2): they have `user_version` 7 and also the table `investment_entries`, and the
      version that is too new is 8, with `supported: 7`. A store that stops at version 4 does not get that table either.
- [ ] SA3 `get` and `save` behave as in the Sent alerts examples, also after closing and reopening. A list with the empty string, a lone
      surrogate, `"\u{10000}"` before `"\uffff"` (code-unit order) and a key of an unknown form reads back exactly. Changing a returned
      value, or the input array after `save` was called, does not change what is stored.
- [ ] SA4 Of two `save` calls with the same `revision`, made through two open stores on one file, exactly one succeeds and the other
      gives `revision-conflict`; the first store then reads the list that was saved. This holds for revision 0 and for a later one.
      When the test has sealed a valid list for the revision `Number.MAX_SAFE_INTEGER`, `get` reads it and a `save` with that revision
      gives `storage`. So does a `save` with `busyTimeoutMs` 0 while another connection holds a write lock. None of these failures
      changes a row.
- [ ] SA5 After a `save` whose keys hold distinctive markers, no file in the store directory contains a marker as UTF-8, nor the key
      bytes. Two saves of the same list store different blobs. A stored blob opens in the test with the subkey and the associated
      data of §Sent alerts, and holds exactly the JSON text of the list.
- [ ] SA6 Each of these stored rows gives `storage` from `get`, and from `save` with the revision of the row, and the row stays as it is:
      a blob with one flipped byte; a row whose revision the test has changed; a valid list sealed with the subkey of another table;
      and texts that the test sealed for the row: one that is not JSON, `null`, `{}`, `"a"`, `["a", 1]`, `["b", "a"]` and
      `["a", "a"]`. A `save` with another revision than that of the row gives `revision-conflict`, and the row stays as well.
- [ ] SA7 `save` rejects with `RangeError` for the revisions −1, 1.5, `NaN`, 2^53 and `"1"`, and for `keys` that are not an array
      (`undefined`, `null`, a string, an object), have a hole, hold a number, are out of order or repeat a key. The message names
      `revision` or `keys`; with both wrong it names `revision`. Nothing is written, and no message holds a marker from an argument.
      After `close()`, both calls with valid arguments give `storage`. No call writes to `console`.
- [ ] SA8 Every Sent alerts example below passes as a test; every fixture carries `"_synthetic": true` where it has a place for it.

### Loan balances (T128)

Tests use temporary directories, synthetic documents and synthetic keys. The schema version becomes 6, which amends S9, S12, PL2, IM2, CO2,
SA2, BU8, RS4, Scenarios examples 1 and 13, U12, RE16, CK6 of `src/check-command/SPEC.md`, and BC7, BR7 and E10 of
`src/backup-command/SPEC.md`. `Store` gets one more field, so the tests of BU1 and RS1 that list its fields list `loanBalances` too. The
test-writer of T128 changes these approved files, only for the version (6), the version that is too new (7), the list of tables, the list of
fields and the entry that fills the new table. The implementer changes no test.

- `src/store/scenarios.open.test.ts`, `scenarios.repository.test.ts`, `pushed-lists.test.ts`, `import-data.open.test.ts`,
  `consents.open.test.ts` and `sent-alerts.open.test.ts`, all in `src/store`: the two versions and the list of tables. In the last two, a
  store that a table in the way stops at version 3 or 4 has no table `loan_balances`. `import-data.open.test.ts` also builds the SPEC's
  tables from the SQL of every migration.
- `backup.test.ts`, `backup.errors.test.ts`, `restore.test.ts` and `restore.errors.test.ts` in `src/store`: the two versions.
- `backup.exports.test.ts` and `restore.exports.test.ts` in `src/store`: the list of fields.
- `src/check-command/run.results.test.ts`: CK6 expects a row in every table, so its store gets an entry too.
- `run.errors.test.ts`, `run.examples.test.ts` and `run.properties.test.ts` in `src/backup-command`: the version that is too new and the two
  versions in its message.
- `tests/helpers/import-data.ts`: `ALL_TABLES`. `tests/helpers/backup-command.ts`, `backup-entry.ts` and `restore-command.ts`: the two
  versions. `tests/helpers/store-backup.ts`: `fillStore` adds entries for a loan with a marker as its id and in a document, and
  `readEverything` reads them, so that every test that means "data in every repository" covers the new table.

- [ ] LB1 `src/store/index.ts` also exports the type `LoanBalanceRepository`, and an open store has `loanBalances` with exactly the functions
      `list` and `add`. The other repositories behave as before: adding an entry changes no row of another table, and their writes change no
      row of `loan_balances`.
- [ ] LB2 A new store has `user_version` 6 and exactly the tables of migrations 1 to 6, and `loan_balances` has the columns and the key of §Loan
      balances and refuses a number below 1 and a second row with the same loan id and number. Stores of version 1, 2, 3, 4 and 5 made by the
      test, each holding what its version can hold, open with `ok` at `user_version` 6, and no earlier row changes. `user_version` 7 gives
      `{ kind: "schema-too-new", found: 7, supported: 6 }` with the file bytes unchanged. A version-5 store that already holds a table
      `loan_balances` gives `open-failed`, stays at version 5 and keeps its rows. A version-5 store opened with another key gives `wrong-key`,
      and its file bytes are unchanged. Amended in T137 (IS2): the new store and the migrated ones have `user_version` 7 and also the table
      `investment_entries`, and the version that is too new is 8, with `supported: 7`. A store that stops at version 5 does not get that table.
- [ ] LB3 `list` and `add` behave as in the Loan balances examples, also after closing and reopening. Twelve entries come back in the order in
      which they were added, also when their days fall. Entries of one loan never appear in the list of another. The documents `null`, `[]`,
      `"x"` and `{ a: undefined, b: 1 }` read back as `JSON.parse(JSON.stringify(document))`. Changing a returned value, or the document after
      `add` was called, does not change what is stored.
- [ ] LB4 Two stores that are open on one file add to one loan in turn: every `add` gives `ok`, and both then list all entries in the order of
      the calls. Two processes that each add 20 entries to one loan at the same time, with `busyTimeoutMs` 10 000, both succeed with every
      call; the list then holds all 40, and those of each process are in its own order. When the test has sealed an entry for the number
      `Number.MAX_SAFE_INTEGER`, `add` gives `storage`. So does an `add` with `busyTimeoutMs` 0 while another connection holds a write lock.
      None of these failures changes a row.
- [ ] LB5 After entries whose documents hold distinctive markers, a day and an amount among them, no file in the store directory contains a
      marker as UTF-8, nor the key bytes. The same document added twice gives two different blobs. A stored blob opens in the test with the
      subkey and the associated data of §Loan balances, and holds exactly the JSON text of the document.
- [ ] LB6 For a loan with three entries, each of these changes by the test gives `storage` from `list`: one flipped byte in the blob of the first,
      the second or the third; the blobs of two entries exchanged; a blob copied from the same number of another loan; a document sealed
      with the subkey of another table; a text that is not JSON, sealed by the test for its row; the first or the second row removed. The
      list of another loan is still `ok`. An `add` to the loan then gives `ok` and changes no row that was there, and `list` still gives `storage`.
- [ ] LB7 `list` and `add` reject with `RangeError` for the loan ids `""`, `"Loan-A"`, `"-a"`, `"a b"`, `"loan-a\n"` and a number. `add` rejects
      with `TypeError` for the documents `undefined`, a function, a cyclic object and `1n`. With both a wrong id and such a document, the error
      is the `RangeError`. The message names `loanId` or `document`, nothing is written, and no message holds a marker from an argument.
      After `close()`, both calls with valid arguments give `storage`. No call writes to `console`.
- [ ] LB8 A store with entries of two loans is copied by `writeStoreBackup` and restored by `restoreStoreBackup` to another path: both lists there
      equal the original ones, and an entry that is added there comes last. A store of version 5 made by the test gives a backup and a
      restored file of version 5 with the same rows; `openStore` then gives version 6 (7 since T137) and an empty list for every loan.
- [ ] LB9 Every Loan balances example below passes as a test; every fixture carries `"_synthetic": true` where it has a place for it.

### Investment entries (T137)

Tests use temporary directories, synthetic documents and synthetic keys. The schema version becomes 7, which amends S9, S12, PL2, IM2, CO2,
SA2, LB2, LB8, BU8, RS4, Scenarios examples 1 and 13, U12, RE16, CK6 of `src/check-command/SPEC.md`, and BC7, BR7 and E10 of
`src/backup-command/SPEC.md`. `Store` gets one more field, so the tests of BU1 and RS1 that list its fields list `investmentEntries` too. The
test-writer of T137 changes these approved files, only for the version (7), the version that is too new (8), the list of tables, the list of
fields and the entries that fill the new table. The implementer changes no test.

- `src/store/scenarios.open.test.ts`, `scenarios.repository.test.ts`, `pushed-lists.test.ts`, `import-data.open.test.ts`,
  `consents.open.test.ts`, `sent-alerts.open.test.ts` and `loan-balances.open.test.ts`, all in `src/store`: the two versions and the list of
  tables. In `consents.open.test.ts` and `sent-alerts.open.test.ts`, a store that a table in the way stops at version 3 or 4 has no table
  `investment_entries`. `import-data.open.test.ts` also builds the SPEC's tables from the SQL of every migration.
- `loan-balances.backup.test.ts` in `src/store`: the version after `openStore`.
- `backup.test.ts`, `backup.errors.test.ts`, `restore.test.ts` and `restore.errors.test.ts` in `src/store`: the two versions.
- `backup.exports.test.ts` and `restore.exports.test.ts` in `src/store`: the list of fields.
- `src/check-command/run.results.test.ts`: CK6 expects a row in every table, so its store gets an entry too.
- `run.errors.test.ts`, `run.examples.test.ts` and `run.properties.test.ts` in `src/backup-command`: the version that is too new and the two
  versions in its message.
- `tests/helpers/import-data.ts`: `ALL_TABLES`. `tests/helpers/backup-command.ts`, `backup-entry.ts` and `restore-command.ts`: the two
  versions. `tests/helpers/store-backup.ts`: `fillStore` adds two entries in one call, one with the marker in its document, and `readEverything` reads
  them, so that every test that means "data in every repository" covers the new table.

- [ ] IS1 `src/store/index.ts` also exports the type `InvestmentEntryRepository`, and an open store has `investmentEntries` with exactly the functions
      `list` and `add`. The other repositories behave as before: adding entries changes no row of another table, and their writes change no
      row of `investment_entries`.
- [ ] IS2 A new store has `user_version` 7 and exactly the tables of migrations 1 to 7, and `investment_entries` has the columns and the key of
      §Investment entries and refuses a number below 1 and a second row with the same number. Stores of version 1, 2, 3, 4, 5 and 6 made by the
      test, each holding what its version can hold, open with `ok` at `user_version` 7, and no earlier row changes. `user_version` 8 gives
      `{ kind: "schema-too-new", found: 8, supported: 7 }` with the file bytes unchanged. A version-6 store that already holds a table
      `investment_entries` gives `open-failed`, stays at version 6 and keeps its rows. A version-6 store opened with another key gives `wrong-key`,
      and its file bytes are unchanged.
- [ ] IS3 `list` and `add` behave as in the Investment entries examples, also after closing and reopening. Twelve entries, added in calls of 1, 4, 2
      and 5 documents, come back in the order in which they were given, also when their days fall. One call with 2 000 documents gives `ok`,
      and `list` returns them in that order. The documents `null`, `[]`, `"x"` and `{ a: undefined, b: 1 }`, added in one call, read back as
      `JSON.parse(JSON.stringify(document))`. Changing a returned value, or the array or a document in it after `add` was called and before its
      promise is awaited, does not change what is stored.
- [ ] IS4 All or none: each of these gives `storage` from an `add` of three documents, no row is added or changed, and after the cause is gone the
      same call gives `ok`. A trigger that the test has put in the file and that refuses the second of the three rows. The highest number is
      `Number.MAX_SAFE_INTEGER` − 2, sealed by the test, so only two numbers are left. `busyTimeoutMs` 0 while another connection holds a write
      lock; the empty array gives `storage` then too.
- [ ] IS5 Two stores that are open on one file add in turn: every `add` gives `ok`, and both then list all entries in the order of the calls. Two
      processes that each make 10 calls with 3 entries at the same time, with `busyTimeoutMs` 10 000, both succeed with every call; the list then
      holds all 60, the 3 of each call stand next to each other in their order, and the calls of each process are in its own order. While
      another connection has added rows in a transaction that is not committed, `list` gives the entries of before that transaction.
- [ ] IS6 After entries whose documents hold distinctive markers, a name, an id, a day and an amount among them, no file in the store directory contains
      a marker as UTF-8, nor the key bytes. The same document twice in one call gives two different blobs with different nonces. A stored blob opens
      in the test with the subkey and the associated data of §Investment entries, and holds exactly the JSON text of the document.
- [ ] IS7 With three entries, each of these changes by the test gives `storage` from `list`: one flipped byte in the blob of the first, the second or
      the third; the blobs of two entries exchanged; a document sealed with the subkey of another table; a text that is not JSON, sealed by the
      test for its row; the first or the second row removed. An `add` then gives `ok` and changes no row that was there, and `list` still gives
      `storage`.
- [ ] IS8 A store with entries of two calls is copied by `writeStoreBackup` and restored by `restoreStoreBackup` to another path: the list there equals
      the original one, and an entry that is added there comes last. A store of version 6 made by the test gives a backup and a restored file of
      version 6 with the same rows; `openStore` then gives version 7 and an empty list.
- [ ] IS9 `add` rejects with `TypeError` when `documents` is `undefined`, `null`, an object, a string or a `Set`, and when one of three elements, the first or
      the last, is `undefined`, a hole, a function, a cyclic object or `1n`. The message names `documents`, nothing is written, and no message holds a
      marker from an argument. After `close()`, `list()`, `add([])` and an `add` with a valid document give `storage`. No call writes to `console`.
- [ ] IS10 Every Investment entries example below passes as a test; every fixture carries `"_synthetic": true` where it has a place for it.

### Backup (T115)

Tests use temporary directories, synthetic documents and synthetic keys. "Opens in the test" means that the test itself checks the header,
derives the subkey and opens the ciphertext by the rules of §Backup, without code of `src/store`. "Unchanged" for a directory means the same
names, kinds, contents and modes of everything in it. No older criterion changes, and no approved test or helper has to change.

- [ ] BU1 `src/store/index.ts` exports `writeStoreBackup` and the types `StoreBackupOptions`, `StoreBackup` and `StoreBackupError`, with the
      signatures of §Backup. `Store` has the same fields as before, and S3 still holds: no new dependency and no new import from another module.
- [ ] BU2 For a store with data in every repository and `now` of example U1, the call gives `ok` with the file name of U1 and the size of the file.
      `backupDir` then holds exactly that one new file, with mode `0o600` (POSIX only), also when it held other files before; those and the mode of
      the directory are unchanged. The directory of the store is unchanged, and so is the modification time of the store file.
- [ ] BU3 The backup of BU2 opens in the test. The result is a database with the `user_version`, the tables and the rows of the store, every
      column and blob included, and the file is 44 bytes larger than it. Written by the test to a new path, it opens with `openStore` and the
      store key, and every repository reads the same as the original. Two backups of one unchanged store have different nonces and ciphertexts.
- [ ] BU4 No backup file contains, as UTF-8, a distinctive marker used as an account id, a bank id, a scenario id or in a document, nor the bytes
      of either key. The opened database contains no marker of a document. The file does not open in the test with the store key, with a
      flipped byte in the header, the nonce, the ciphertext or the tag, or without its last byte.
- [ ] BU5 The call rejects with `RangeError`, and both directories are unchanged, for: a relative `storePath` or `backupDir`, and one with a
      `..` segment; a `storeKey` or `backupKey` of 31 or 33 bytes, or that is not a `Uint8Array`; a `now` that is an invalid `Date`, not a
      `Date`, one millisecond before 1970 or the first one of the year 10000; `busyTimeoutMs` −1, 1.5 or 2147483648; `maxStoreBytes` 0, −1, 1.5 or
      1073741825. The message names the argument, with two wrong ones the first in the order of "Arguments", and holds no marker from a value.
      The first and the last millisecond of the allowed years, `busyTimeoutMs` 0 and 2147483647 and `maxStoreBytes` 1073741824 are accepted.
- [ ] BU6 When the test overwrites both key buffers and sets `now` to another time right after the call, before it awaits the promise, the result
      and the file are those of the original values. The call itself changes neither buffer. Two keys with the same bytes, in one array or in two,
      give `same-key`, also when neither directory exists.
- [ ] BU7 Each of these gives the stated error, with both directories unchanged and no file created: nothing at `storePath`, a missing parent
      directory, or a symbolic link without a target: `store-missing`. A directory, a named pipe (without waiting; POSIX only) or a file of
      synthetic text at `storePath`: `store-unreadable`. An empty file, a database with `user_version` 0 with and without a table, one with
      `user_version` 1 without `store_meta`, and a store without its `key-check` row: `not-a-store`. Another store key: `wrong-key`. A store in which
      the test has overwritten the root page of the table `scenarios` with zeros: `damaged`. A store of N bytes with `maxStoreBytes` N − 1:
      `store-too-large`, while N gives `ok`.
- [ ] BU8 Stores of version 1, 2, 3 and 4 made by the test, each holding what its version can hold, give `ok`; the opened copy has the same
      version, tables and rows, and the store file is byte-identical to before. A store with `user_version` 6 gives
      `{ kind: "schema-too-new", found: 6, supported: 5 }` with the right and with another store key, and no file. Amended in T128 (LB2): the
      store that is too new has `user_version` 7, with `found: 7, supported: 6`. LB8 adds the store of version 5. Amended in T137 (IS2): it has
      `user_version` 8, with `found: 8, supported: 7`. IS8 adds the store of version 6.
- [ ] BU9 With a store that is open in the same process, the call gives `ok`, and that store can read and write afterwards. While a raw connection
      has an open transaction with an insert that is not committed, the call gives `ok`, and the copy does not hold the row. While one holds
      `BEGIN EXCLUSIVE`, a call with `busyTimeoutMs` 0 gives `store-unreadable`, and after its release `ok`. While another process or thread commits
      one transaction after the other, each of which gives two rows the same new revision, ten calls in a row, each with another `now`, give
      `ok`, and in every copy the two revisions are equal and the integrity check gives `ok`. When the test has copied a store together with the
      journal of a transaction that had written pages but was not committed, a call for the copy gives `store-unreadable`, and both files are
      byte-identical to before.
- [ ] BU10 A missing `backupDir`, a regular file there and a symbolic link without a target give `directory-missing`, and nothing is created. A
      symbolic link to a directory works. A directory without write permission gives `write-failed` (POSIX only; skipped as root). With a file, a
      directory or a symbolic link without a target at the final name, or a file at the temporary name of step 7, the result is `already-exists` and
      `backupDir` is unchanged. Of two calls with the same `now`, started without waiting for the first, exactly one gives `ok` and the other
      `already-exists`, and the one file opens in the test.
- [ ] BU11 Every result above that is not `ok` has exactly the fields of `StoreBackupError`, and neither its JSON nor the message of a thrown error
      holds a marker from a path, an id or a document, or a key as hex, base64 or a list of numbers. No call writes to `console`.
- [ ] BU12 Every Backup example below passes as a test; every fixture carries `"_synthetic": true` where it has a place for it.

Added by T123 for behaviour that T115 built; the tests are a follow-up task (§Out of scope). "Cannot be read" means that reading the page gives an
error, not that it holds other bytes. The store holds a synthetic document that fills several pages of its own, and every other page can be read.

- [ ] BU13 When the last page of the long document cannot be read, the call gives exactly `{ kind: "store-unreadable" }`, both directories are
      unchanged, and no file is created. When the page can be read again, the same call gives `ok`, and the opened copy holds the row of the
      document with every byte. When the page can no longer be read only after the check of step 4.4, the call gives `ok` with that same row.
- [ ] BU14 When, instead, a free page that is not part of the list of free pages cannot be read, the call gives `ok`. The opened copy has the
      `user_version`, the tables and the rows of the store, every column and blob included, and its integrity check gives `ok`.

### Restore (T116)

Tests use temporary directories, synthetic documents and synthetic keys. "Sealed by the test" means that the test itself makes the backup file from
a header, a nonce and a database by the rules of §Backup, without code of `src/store`. "Unchanged" for a directory is meant as in Backup (T115).
"Nothing restored" means that the directory of the backup and the directory of `storePath` are unchanged. No older criterion changes, and no
approved test or helper has to change.

- [ ] RS1 `src/store/index.ts` exports `restoreStoreBackup` and the types `StoreRestoreOptions`, `StoreRestore` and `StoreRestoreError`, with the
      signatures of §Restore. `Store` has the same fields as before, and S3 still holds: no new dependency and no new import from another module.
- [ ] RS2 For a backup that `writeStoreBackup` made of a store with data in every repository, the call gives `ok` with the size of the new file. The
      file is byte-identical to the database in the backup and has mode `0o600` (POSIX only). The directory of `storePath` holds exactly that one
      new file, also when it held other files before; those, the mode of the directory and the directory of the backup are unchanged.
- [ ] RS3 The store of RS2 opens with `openStore` and the store key, every repository reads the same as the original, and a new scenario can be
      saved in it and read again after closing and reopening. The original store file stays byte-identical all the while.
- [ ] RS4 Backups of stores of version 1, 2, 3 and 4, each holding what its version can hold, give `ok`, and the new file has the same version,
      tables and rows. `openStore` then gives version 5 with the same scenarios. A database with `user_version` 6, sealed by the test, gives
      `{ kind: "schema-too-new", found: 6, supported: 5 }` with the right and with another store key, and nothing restored. Amended in T128
      (LB2): `openStore` gives version 6, and the database that is too new has `user_version` 7, with `found: 7, supported: 6`. LB8 adds the
      store of version 5. Amended in T137 (IS2): `openStore` gives version 7, and the database that is too new has `user_version` 8, with
      `found: 8, supported: 7`. IS8 adds the store of version 6.
- [ ] RS5 The call rejects with `RangeError`, and nothing is restored, for: a relative `backupPath` or `storePath`, and one with a `..` segment; a
      `backupKey` or `storeKey` of 31 or 33 bytes, or that is not a `Uint8Array`; `maxStoreBytes` 0, −1, 1.5 or 1073741825. The message names the
      argument, with two wrong ones the first in the order of "Arguments", and holds no marker from a value. `maxStoreBytes` 1073741824 is accepted.
- [ ] RS6 When the test overwrites both key buffers right after the call, before it awaits the promise, the result and the file are those of the
      original values. The call itself changes neither buffer. Two keys with the same bytes, in one array or in two, give `same-key`, also when
      neither path exists.
- [ ] RS7 Each of these gives the stated error, with nothing restored. A missing directory of `storePath`, a regular file there, and a symbolic link
      without a target there: `directory-missing`. At `storePath` a store, an empty file, a directory, a named pipe (without waiting; POSIX only) or a
      symbolic link with or without a target: `already-exists`. Nothing at `storePath`, but an empty file at that path followed by `-journal`,
      `-wal` or `-shm`: `journal-exists`. A directory without write permission: `write-failed` (POSIX only; skipped as root). A symbolic link to a
      directory as the directory of `storePath` works.
- [ ] RS8 Each of these gives the stated error, with nothing restored. Nothing at `backupPath`, or a missing parent directory: `backup-missing`. A
      directory, a named pipe (without waiting; POSIX only), a symbolic link to a good backup, or a file without read permission (POSIX only;
      skipped as root): `backup-unreadable`. A backup of a store of N bytes with `maxStoreBytes` N − 1: `backup-too-large`, while N gives `ok`.
- [ ] RS9 Each of these files gives the stated error, with nothing restored. An empty file, the first 15 bytes of a backup, synthetic text of 100
      bytes, a store file that is not sealed, and a backup with another byte in the first 15 or with 0 as its format version: `not-a-backup`. A
      backup with the format version 2: `{ kind: "format-too-new", found: 2, supported: 1 }`. The first 16 and the first 43 bytes of a backup, one
      without its last byte or with one byte more, one with a flipped byte in the nonce, the ciphertext or the tag, and a good one with another
      backup key: `backup-not-opened`.
- [ ] RS10 Each of these contents, sealed by the test, gives the stated error, with nothing restored. No bytes, synthetic text, a database with
      `user_version` 0 with and without a table, one with `user_version` 1 without `store_meta`, and a store without its `key-check` row:
      `not-a-store`. A store in which the root page of the table `scenarios` is overwritten with zeros: `damaged`. A good backup with another store
      key gives `wrong-store-key`.
- [ ] RS11 Of two calls with one `storePath` and the backups of two different stores, started without waiting for the first, exactly one gives `ok`
      and the other `already-exists`, and the file is the store of the one that gave `ok`. In each of 20 rounds, each with a new `storePath`,
      another process tries to create a synthetic file with flag `wx` at that path while the call runs: exactly one of the two succeeds, the
      file has the content of that one, and no temporary file is left.
- [ ] RS12 Every result above that is not `ok` has exactly the fields of `StoreRestoreError`, and neither its JSON nor the message of a thrown error
      holds a marker from a path, an id or a document, or a key as hex, base64 or a list of numbers. No call writes to `console`. Every Restore
      example below passes as a test; every fixture carries `"_synthetic": true` where it has a place for it.

## Invariants

- Data at rest is encrypted; the key comes from the production machine, never the repo.
  Exception (T009 decision): the withholding-table zip is public data, so it is stored as fetched,
  not encrypted. Its integrity rests on the pinned SHA-256 values, which are checked on every load.
  Scenario documents are sealed one by one with AES-256-GCM (§ Encryption, T015); ids and revisions
  are plain text. Pushed lists are sealed the same way; only the account id is plain text (T061).
  Import data are sealed the same way; plain text are only the columns listed in § Import data (T064).
  Consent documents are sealed the same way; plain text are only the bank id and the revision (T070).
  The list of sent alerts is sealed the same way; plain text are only the fixed row id and the revision (T109).
  Entered loan balances are sealed the same way; plain text are only the loan id and the number of the entry (T128).
  Investment entries are sealed the same way; plain text is only the number of the entry (T137).
  A backup is sealed as a whole with a key of its own; only its header, size and name are plain (T115).
  The baseline file is the user's plain JSON file, which store only reads.
- No financial data in logs or error messages (ids and counts only).
- Migrations are forward-only and tested on synthetic data.
- Tests use temporary databases with synthetic data only.
- Money is integer øre; no floating point for money.
- No rate, limit or tax literal in code; values are read from data/ by fact id.
- The withholding tables are never committed or vendored. They are fetched only into the instance's
  private directory, outside this repository.

Withholding tables (property tests):
- `verifyWithholdingZip(bytes, source)` returns text only when the length and the SHA-256 of `bytes`
  equal the pinned values. Changing any single byte of a valid zip never returns `ok: true`.
- Whenever load or verify returns `ok: true`, the UTF-8 encoding of the text has length `entryBytes`
  and SHA-256 `entrySha256`.
- Verify and load are deterministic, and do not mutate their arguments.
- Load never writes and never calls the network.
- Fetch never leaves an unverified file at the target path, nor a temporary file after it returns
  (any outcome).
- Fetch with a valid file present makes no request.
- Every request goes to `source.url` or to an `https:` URL on the same host and port, and there are at
  most `maxRedirects + 1` requests per fetch.
- No more than `zipBytes` plus one chunk is read from any response body.

Scenarios and baseline (property tests, T015):
- Model test: for any sequence of `create`, `update`, `remove`, `get` and `list` calls with ids from
  a small valid set, revisions from 1 to 5 and arbitrary JSON documents (fast-check `jsonValue`) within
  the size cap, every result equals that of an in-memory reference map that stores
  `JSON.parse(JSON.stringify(document))`. The same holds after closing and reopening the store between
  any two calls.
- A failed call (`not-found`, `already-exists`, `revision-conflict`, `storage`, or a throw) never
  changes the stored rows.
- Revisions start at 1 and grow by exactly 1 per successful `update`; `list` ids are strictly
  ascending.
- For any JSON document, the stored blob never contains the JSON text, and opening it with a
  different key or for a different id or revision fails.
- For any JSON value written to the baseline file within `maxBytes`, with or without a BOM, the
  source returns a deep-equal value; the source never writes.

Access link file (property test, T032):
- For any file content that is not exactly one access link and a `\n`, `write` and `remove` leave the
  file unchanged.

Pushed lists (property tests, T061):
- Model test: for any sequence of `get` and `save` calls with account ids and Actual account ids from a
  small valid set and any valid id lists, every result equals that of an in-memory map from account id to
  (Actual account id, ids), where `get` with another Actual account id gives `[]`. The same holds after
  closing and reopening the store between any two calls.
- A call that rejects never changes the stored rows, and `save` never changes another account's row.
- For any list, the stored blob contains neither the JSON text, nor an id, nor the Actual account id, and
  opening it with another key or for another account id fails.

Import data (property tests, T064):
- Model test: for any sequence of `commit` calls and reads with account ids, record ids, numbers and days from small
  valid sets, any JSON documents and any expected revisions, every result equals that of an in-memory model. The same
  holds after closing and reopening the store between any two calls.
- A commit either applies all its changes and raises the revision by exactly 1, or changes nothing.
- Event numbers of an account are 1, 2, 3, … without gaps, and a saved event never changes.
- No call removes a record, an event or a balance.
- For any well-formed record ids, two different ids never share a row, and `records` returns each id exactly as given
  (T065).

Consents (property test, T070):
- Model test: for any sequence of `get`, `save` and `bankIds` calls with bank ids from a small valid set, any JSON
  documents and any expected revisions, every result equals that of an in-memory map that stores
  `JSON.parse(JSON.stringify(document))`. The same holds after closing and reopening the store between any two calls. A
  failed `save` changes nothing, and no call changes another bank's row.
- The revision of a bank grows by exactly 1 per successful `save`, and a revision that was replaced is never accepted again.
- For any document, opening the stored blob with another key, or for another bank id or revision, fails (T071).

Sent alerts (property tests, T109):
- Model test: for any sequence of `get` and `save` calls with any valid lists and any expected revisions, every result equals that
  of an in-memory pair of a revision and a list. The same holds after closing and reopening the store between any two calls.
- The revision grows by exactly 1 per successful `save`, and a revision that was replaced is never accepted again. A call that fails
  or rejects changes nothing.
- For any array of strings that is not strictly ascending, `save` rejects and the stored row stays as it is.
- For any list, opening the stored blob with another key or for another revision fails. When the JSON text has at least 16 bytes, the
  blob does not contain it.

Loan balances (property tests, T128):
- Model test: for any sequence of `list` and `add` calls with loan ids from a small valid set and any JSON documents, every result equals that
  of an in-memory map from loan id to a list to which `JSON.parse(JSON.stringify(document))` is added. The same holds after closing and
  reopening the store between any two calls.
- No call changes or removes a stored row, and an `add` that gives `ok` adds exactly one. The numbers of a loan are 1, 2, 3, … without gaps. A
  call that fails or rejects changes nothing.
- For any document, opening the stored blob with another key, or for another loan id or number, fails.

Investment entries (property tests, T137):
- Model test: for any sequence of `list` calls and `add` calls with 0 to 5 JSON documents each, every result equals that of an in-memory list to which
  `JSON.parse(JSON.stringify(document))` of each document is added in order. The same holds after closing and reopening the store between any
  two calls.
- No call changes or removes a stored row, and an `add` that gives `ok` adds exactly as many rows as it was given documents. The numbers are 1, 2, 3, …
  without gaps. A call that fails or rejects changes nothing, whatever the position of the document that caused it.
- For any document, opening the stored blob with another key, or for another number, fails.

Backup (property tests, T115):
- For any set of scenarios with arbitrary JSON documents within the size cap, the opened backup has exactly the rows of the store, and the
  store file is byte-identical before and after the call.
- For any backup file, changing any one byte or cutting off any number of bytes at the end makes it fail to open.
- For any two allowed times in different seconds, the earlier one gives the file name that is smaller in code-unit order.
- A call that gives an error or rejects leaves the names, kinds, contents and modes in both directories as they were. No call changes or
  removes a file that it did not create.

Restore (property tests, T116):
- Round trip: for any set of scenarios with arbitrary JSON documents within the size cap, a store that is backed up and restored to another path
  lists the same scenarios as the original, and the backup file is byte-identical before and after the restore.
- For any backup file, changing any one byte or cutting off any number of bytes at the end gives `not-a-backup`, `format-too-new` or
  `backup-not-opened`, and nothing is restored.
- A call that gives an error or rejects leaves the names, kinds, contents and modes in the directory of the backup and in that of `storePath` as
  they were. No call changes or removes a file that it did not create.

## Synthetic examples

Every example and fixture carries `"_synthetic": true`. The zip `Z` is built in the test: one deflate
entry named `tables.txt`, holding the synthetic table text `T` of `src/tax/SPEC.md` § Synthetic
examples (CRLF line endings). `S` = `{ year: 2026, url: "https://tables.example/2026/tables.zip",
zipSha256: sha256(Z), zipBytes: Z.length, entryName: "tables.txt", entrySha256: sha256(T),
entryBytes: T.length }`. `D` is an empty temporary directory, and `F` is a fake fetch that answers
200 with `Z`. `O = { fetch: F, timeoutMs: 1_000, maxRedirects: 2 }`.

| # | Call | Expected |
|---|---|---|
| 1 | `withholdingTablesPath("/srv/tables", 2026)` | `"/srv/tables/withholding-tables-2026.zip"` |
| 2 | `verifyWithholdingZip(Z, S)` | `{ ok: true, value: T }` |
| 3 | `verifyWithholdingZip(Z with byte 10 flipped, S)` | `checksum-mismatch`, part `zip` |
| 4 | `verifyWithholdingZip(Z, { ...S, zipBytes: Z.length + 1 })` | `size-mismatch`, part `zip`, `expected Z.length + 1`, `actual Z.length` |
| 5 | `verifyWithholdingZip(Z, { ...S, entryName: "other.txt" })` | `bad-zip`, `entry-name` |
| 6 | `verifyWithholdingZip(Z, { ...S, url: "http://tables.example/x.zip" })` | `invalid-source`, field `url` |
| 7 | `loadWithholdingTables(D, S)` | `{ kind: "missing", year: 2026, path: D + "/withholding-tables-2026.zip" }` |
| 8 | `fetchWithholdingTables(D, S, O)` | `{ status: "fetched" }`; `F` called once |
| 9 | then `loadWithholdingTables(D, S)` | `{ ok: true, value: T }` |
| 10 | then `fetchWithholdingTables(D, S, O)` again | `{ status: "already-present" }`; `F` not called again |
| 11 | `F` answers 302 `location: /2026/moved.zip`, then 200 with `Z` | `fetched`; second request to `https://tables.example/2026/moved.zip` |
| 12 | `F` answers 302 `location: https://other.example/tables.zip` | `redirect-refused`, `host`; nothing written |
| 13 | `F` answers 200 with `content-length: Z.length + 1` | `size-mismatch`, part `zip`; body not read |
| 14 | `F` answers 503 | `{ kind: "http-status", year: 2026, status: 503 }` |
| 15 | `F` answers 200 with `Z` flipped at byte 10 | `checksum-mismatch`, part `zip`; `D` stays empty |
| 16 | `fetchWithholdingTables("tables", S, O)` | `invalid-dir` |

### Scenarios (T015)

`D` is an empty temporary directory, `P = D + "/store/app.db"`, `K = new Uint8Array(32).fill(7)` and
`K2 = new Uint8Array(32).fill(8)`. `O = { path: P, key: K, busyTimeoutMs: 1_000, maxScenarioBytes:
65_536 }`. Documents: `A = { "version": 1, "name": "Synthetic plan A", "_synthetic": true }`, `B` the
same with name `"Synthetic plan B"`. `id = "scn-0000000000000001"`.

| # | Call | Expected |
|---|---|---|
| 1 | `openStore(O)` | `ok: true`; `D/store` mode `0o700`, `P` mode `0o600`, `user_version` 1 (2 since T061, 3 since T065, 4 since T071, 5 since T109, 6 since T128, 7 since T137) |
| 2 | `scenarios.list()` | `{ ok: true, value: [] }` |
| 3 | `scenarios.create(id, A)` | `{ ok: true, value: { id, revision: 1, document: A } }` |
| 4 | `scenarios.create(id, B)` | `{ ok: false, error: { kind: "already-exists" } }` |
| 5 | `scenarios.update(id, 1, B)` | `{ id, revision: 2, document: B }` |
| 6 | `scenarios.update(id, 1, A)` | `revision-conflict`; `get(id)` still gives revision 2, `B` |
| 7 | `scenarios.remove(id, 1)` | `revision-conflict` |
| 8 | `scenarios.remove(id, 2)` | `{ ok: true, value: null }`; then `get(id)` gives `not-found` |
| 9 | `scenarios.get("Scn-1")` | rejects with `RangeError` |
| 10 | `scenarios.create(id, undefined)` | rejects with `TypeError` |
| 11 | `create` of a document whose JSON text is 65 537 bytes | `storage`; nothing written |
| 12 | `close()`, then `openStore({ ...O, key: K2 })` | `{ kind: "wrong-key" }` |
| 13 | test sets `user_version` to 2, then `openStore(O)` | `{ kind: "schema-too-new", found: 2, supported: 1 }`; since T061: version 3, `found: 3, supported: 2`; since T065: version 4, `found: 4, supported: 3`; since T071: version 5, `found: 5, supported: 4`; since T109: version 6, `found: 6, supported: 5`; since T128: version 7, `found: 7, supported: 6`; since T137: version 8, `found: 8, supported: 7` |
| 14 | `openStore({ ...O, path: "app.db" })` | rejects with `RangeError` |
| 15 | `openStore({ ...O, busyTimeoutMs: 2_147_483_648 })` | rejects with `RangeError` (T076) |

### Baseline (T015)

`Q = D + "/baseline.json"`, `src = createBaselineSource({ path: Q, maxBytes: 1_024 })`.

| # | File at `Q` | `src()` |
|---|---|---|
| 1 | none | `{ ok: false, error: { kind: "missing" } }` |
| 2 | `{"version":1,"_synthetic":true}` | `{ ok: true, value: { version: 1, _synthetic: true } }` |
| 3 | the same with a leading BOM | the same value |
| 4 | `{` | `invalid-json` |
| 5 | a symbolic link to the file of row 2 | `unreadable` |
| 6 | 1 025 bytes of valid JSON | `unreadable` |
| 7 | a directory | `unreadable` |
| 8 | a named pipe without a writer (T076) | `unreadable`, without waiting |
| — | `createBaselineSource({ path: "baseline.json", maxBytes: 1_024 })` | throws `RangeError` |

### Access link file (T032)

`L1` is `http://127.0.0.1:8790/login?token=` followed by 43 times `A`, and `L2` the same with `B`. Each
row starts with a new object and the stated content at the path.

| # | At the path | Calls | Result, and then at the path |
|---|---|---|---|
| 1 | nothing | `write(L1)` | ok; `L1` and `\n`, mode `0o600` |
| 2 | `L1` and `\n` | `write(L2)` | ok; `L2` and `\n` |
| 3 | `{"_synthetic": true}` | `write(L1)` | `not-replaceable`; unchanged |
| 4 | nothing | `write(L1)`, `remove()` | ok, ok; nothing |
| 5 | `L2` and `\n` | `remove()` | ok; unchanged |

### Pushed lists (T061)

`O` as in the Scenarios examples. `p` is `store.pushedLists` of `openStore(O)`. Short ids stand in for record ids.

| # | Call | Expected |
|---|---|---|
| P1 | `p.get("acc-001", "act-001")` on a new store | `{ ok: true, value: [] }` |
| P2 | `p.save("acc-001", "act-001", ["r1", "r2"])`, then `p.get("acc-001", "act-001")` | `ok` with `null`; then `["r1", "r2"]` |
| P3 | then `p.get("acc-001", "act-009")` | `[]` |
| P4 | then `p.save("acc-001", "act-009", ["r3"])`, then `get` with `act-009` and with `act-001` | `["r3"]`; `[]` |
| P5 | then `p.save("acc-002", "act-002", [])`, then `p.get("acc-001", "act-009")` | `["r3"]` |
| P6 | `close()`, reopen with `O`, then `get("acc-001", "act-009")` | `["r3"]` |
| P7 | `p.save("acc-001", "act-001", ["r2", "r1"])` | rejects with `RangeError`; the row is unchanged |
| P8 | `p.get("Acc-1", "act-001")` | rejects with `RangeError` |
| P9 | the test copies the blob of `acc-001` to a row `acc-003`, then `p.get("acc-003", "act-009")` | `{ ok: false, error: { kind: "storage" } }` |

### Import data (T064)

`O` as in the Scenarios examples. `m` is `store.imports` of `openStore(O)`. The documents are short stand-ins, since
store does not look inside them. The rows run in order on one store; "value" is the `value` of an `ok` result.

| # | Call | Expected |
|---|---|---|
| M1 | `m.state("acc-001")`, `m.records("acc-001")`, `m.events("acc-001", 0)`, `m.balances("acc-001")` on a new store | values `{ revision: 0, state: null }`, `{ revision: 0, records: [] }`, `[]`, `[]` |
| M2 | `m.commit("acc-001", 0, { state: { n: 1 }, putRaw: { number: 1, document: { pages: ["{}"] } } })`, then `m.state("acc-001")` and `m.raw("acc-001", 1)` | value `1`; `{ revision: 1, state: { n: 1 } }`; `{ pages: ["{}"] }` |
| M3 | `m.commit("acc-001", 1, { state: { n: 2 }, insertRecords: [{ id: "r2", document: { a: 2 } }, { id: "r1", document: { a: 1 } }], appendEvents: [{ e: "x" }, { e: "y" }], putBalance: { day: "2026-03-10", document: { amount: 120000 } } })`, then `m.records("acc-001")` and `m.events("acc-001", 1)` | value `2`; revision 2 with `r1`, then `r2`; `[{ number: 2, document: { e: "y" } }]` |
| M4 | `m.commit("acc-001", 1, { state: { n: 9 } })` | error `revision-conflict`; the state is still `{ n: 2 }` |
| M5 | `m.commit("acc-001", 2, { state: { n: 9 }, updateRecords: [{ id: "r1", document: { a: 5 } }], insertRecords: [{ id: "r2", document: {} }] })` | error `already-exists`; revision 2 and `r1` unchanged |
| M6 | `m.commit("acc-001", 2, { state: { n: 9 }, updateRecords: [{ id: "r9", document: {} }] })` | error `not-found`; revision 2 |
| M7 | `m.commit("acc-001", 2, { state: { n: 3 }, deleteRaws: [1, 7], putBalance: { day: "2026-03-10", document: { amount: 90000 } } })`, then `m.raw("acc-001", 1)` and `m.balances("acc-001")` | value `3`; error `not-found`; `[{ day: "2026-03-10", document: { amount: 90000 } }]` |
| M8 | `m.commit("acc-001", 3, { state: {}, putBalance: { day: "2026-02-30", document: {} } })` | rejects with `RangeError`; revision 3 |
| M9 | `m.state("acc-002")` | value `{ revision: 0, state: null }` |
| M10 | `m.commit("acc-001", 3, { state: {}, insertRecords: [{ id: "r3", document: {} }, null] })` | rejects with `RangeError`; revision 3, and no record `r3` (T076) |

### Consents (T070)

`O` as in the Scenarios examples. `c` is `store.consents` of `openStore(O)`. The rows run in order on one store; "value"
is the `value` of an `ok` result.

| # | Call | Expected |
|---|---|---|
| K1 | `c.get("bank-b")` and `c.bankIds()` on a new store | values `{ revision: 0, document: null }` and `[]` |
| K2 | `c.save("bank-b", 0, { n: 1 })`, then `c.get("bank-b")` | value `1`; `{ revision: 1, document: { n: 1 } }` |
| K3 | `c.save("bank-b", 0, { n: 9 })` | error `revision-conflict`; still `{ n: 1 }` |
| K4 | `c.save("bank-b", 1, { n: 2 })`, `c.save("bank-a", 0, {})`, then `c.bankIds()` | values `2`, `1`, `["bank-a", "bank-b"]` |
| K5 | `c.save("bank-c", 3, {})` | error `revision-conflict`; no row for `bank-c` |
| K6 | `c.get("Bank-B")`; `c.save("bank-b", 2, undefined)` | rejects with `RangeError`; rejects with `TypeError` |
| K7 | the test copies the row of `bank-b` to `bank-d`, then `c.get("bank-d")` | error `storage` |
| K8 | `c.save("bank-a", 1, null)`, then `c.get("bank-a")` | value `2`; `{ revision: 2, document: null }` |

### Sent alerts (T109)

`O` as in the Scenarios examples. `a` is `store.sentAlerts` of `openStore(O)`. The rows run in order on one store; "value" is the
`value` of an `ok` result. The keys are synthetic; `other:x` has a form that no alert has.

| # | Call | Expected |
|---|---|---|
| N1 | `a.get()` on a new store | value `{ revision: 0, keys: [] }` |
| N2 | `a.save(0, ["consent-ending:14:c1"])`, then `a.get()` | value `1`; `{ revision: 1, keys: ["consent-ending:14:c1"] }` |
| N3 | `a.save(0, ["other:x"])`, then `a.get()` | error `revision-conflict`; as in N2 |
| N4 | `a.save(1, ["consent-ending:14:c1", "consent-ending:3:c1", "other:x"])`, then `a.get()` | value `2`; revision 2 with the three keys in that order |
| N5 | `a.save(2, ["other:x", "consent-ended:c1"])` | rejects with `RangeError`; the list is as in N4 |
| N6 | `a.save(2, ["other:x", "other:x"])` | rejects with `RangeError`; the list is as in N4 |
| N7 | `close()`, reopen with `O`, then `a.get()` | as in N4 |
| N8 | `a.save(2, [])`, then `a.get()` | value `3`; `{ revision: 3, keys: [] }` |
| N9 | `a.save(3, [])` | value `4` |
| N10 | `a.save(9, [])` | error `revision-conflict`; still revision 4 |
| N11 | the test sets the stored revision to 5, then `a.get()`, `a.save(5, [])` and `a.save(4, [])` | errors `storage`, `storage` and `revision-conflict`; the row is unchanged |

### Loan balances (T128)

`O` as in the Scenarios examples. `b` is `store.loanBalances` of `openStore(O)`. The documents have the form of `src/loans/SPEC.md` § Monthly
balances, with invented round amounts in øre; the store does not check it. `X1 = { version: 1, loanId: "loan-a", day: "2030-01-31", balance:
110000 }`, `X2` is `X1` with `balance: 1100000` (a correction), `X3` is `X1` with `day: "2029-12-31"` and `balance: 1200000` (an earlier day),
and `X4` is `X1` with `balance: null` (a withdrawal). `Y1` is `X1` with `loanId: "loan-b"`. The rows run in order on one store; "value" is the
`value` of an `ok` result.

| # | Call | Expected |
|---|---|---|
| L1 | `b.list("loan-a")` on a new store | value `[]` |
| L2 | `b.add("loan-a", X1)`, then `b.list("loan-a")` | values `null`; `[X1]` |
| L3 | `b.add("loan-a", X2)`, `b.add("loan-a", X3)`, then `b.list("loan-a")` | values `null`, `null`; `[X1, X2, X3]`, in the order added and not by day |
| L4 | `b.add("loan-b", Y1)`, then `b.list("loan-b")` and `b.list("loan-a")` | values `null`; `[Y1]`; as in L3 |
| L5 | `close()`, reopen with `O`, `b.add("loan-a", X4)`, then `b.list("loan-a")` | values `null`; `[X1, X2, X3, X4]` |
| L6 | `b.add("loan-a", X4)` again, then `b.list("loan-a")` | values `null`; `[X1, X2, X3, X4, X4]` |
| L7 | `b.add("Loan-A", X1)`; `b.add("loan-a", undefined)` | rejects with `RangeError`; rejects with `TypeError`; the list is as in L6 |
| L8 | the test copies the row 1 of `loan-b` to `loan-c`, then `b.list("loan-c")` | error `storage` |
| L9 | the test removes the row 2 of `loan-a`, then `b.list("loan-a")` and `b.list("loan-b")` | error `storage`; value `[Y1]` |

### Investment entries (T137)

`O` as in the Scenarios examples. `e` is `store.investmentEntries` of `openStore(O)`. The documents have the form of `src/investments/SPEC.md`
§ Entries, with invented names and round amounts in øre; the store does not check it. The rows run in order on one store; "value" is the `value` of
an `ok` result.

- `F1 = { version: 1, kind: "fund", fundId: "fund-a", fund: { name: "Example fund A", group: null } }`; `F2` is `F1` with `fundId: "fund-b"` and the
  name `"Example fund B"`.
- `M1 = { version: 1, kind: "movement", movementId: "m1", movement: { fundId: "fund-a", type: "purchase", day: "2030-01-10", amount: 100000 } }`; `M2` is
  `M1` with `amount: 10000` (a correction).
- `V1 = { version: 1, kind: "value", fundId: "fund-a", day: "2029-12-31", value: 110000 }` (an earlier day); `V2` is `V1` with `value: null` (a withdrawal).

| # | Call | Expected |
|---|---|---|
| J1 | `e.list()` on a new store | value `[]` |
| J2 | `e.add([F1])`, then `e.list()` | values `null`; `[F1]` |
| J3 | `e.add([M1, F2, V1])`, then `e.list()` | values `null`; `[F1, M1, F2, V1]`, in the order given and not by day or fund |
| J4 | `e.add([])`, then `e.list()` | values `null`; as in J3 |
| J5 | `close()`, reopen with `O`, `e.add([M2])`, then `e.list()` | values `null`; `[F1, M1, F2, V1, M2]` |
| J6 | `e.add([V2, V2])`, then `e.list()` | values `null`; `[F1, M1, F2, V1, M2, V2, V2]` |
| J7 | `e.add([F1, undefined])`; `e.add(F1)` (cast) | both reject with `TypeError`; the list is as in J6 |
| J8 | the test sets `document` of the row 7 to that of the row 6, then `e.list()` | error `storage` |
| J9 | the test puts the row 7 back and removes the row 2, then `e.list()` | error `storage` |
| J10 | `e.add([M1])`, then `e.list()` | value `null`; error `storage`; the new row has the number 8 |

### Backup (T115)

`D`, `P`, `K`, `K2`, `A` and `id` as in the Scenarios examples. The store at `P` was made with `openStore(O)`, holds the scenario `A` under `id`
and is closed. The test has created the empty directory `B = D + "/backups"`. `KB = new Uint8Array(32).fill(9)`.
`U = { storePath: P, storeKey: K, backupDir: B, backupKey: KB, now: new Date("2026-03-10T04:05:06.789Z"), busyTimeoutMs: 1_000,
maxStoreBytes: 16_777_216 }`. `N` is the size of the file at `P`. The rows run in order.

| # | Call | Expected |
|---|---|---|
| U1 | `writeStoreBackup(U)` | value `{ fileName: "store-backup-20260310T040506Z.enc", bytes: N + 44 }`; `B` holds only that file |
| U2 | the test reads the first 16 bytes of the file | `66 69 6e 61 6e 63 65 2d 62 61 63 6b 75 70 00 01` (hex) |
| U3 | the test opens the file with `KB`, writes the database to a new path, and calls `openStore` there with `K` and `scenarios.get(id)` | `{ id, revision: 1, document: A }` |
| U4 | `writeStoreBackup(U)` again | error `already-exists`; the file of U1 is unchanged |
| U5 | with `now` `2026-03-10T04:05:07.000Z` | value with the file name `store-backup-20260310T040507Z.enc`; `B` holds two files |
| U6 | with `backupKey: new Uint8Array(32).fill(7)` | error `same-key` |
| U7 | with `storeKey: K2` | error `wrong-key` |
| U8 | with `backupDir: D + "/not-mounted"` | error `directory-missing`; that directory does not exist afterwards |
| U9 | with `storePath: D + "/store/other.db"` | error `store-missing`; that file does not exist afterwards |
| U10 | with `now` of U1 and `maxStoreBytes: N - 1` | error `store-too-large` |
| U11 | with `backupDir: "backups"` | rejects with `RangeError` |
| U12 | the test sets `user_version` of the store to 8 (6 before T128, 7 before T137), then the call with `now` `2026-03-10T04:05:08.000Z` | error `{ kind: "schema-too-new", found: 8, supported: 7 }` (before T128 6 and 5, before T137 7 and 6); `B` still holds two files |

### Restore (T116)

`D`, `P`, `O`, `K`, `K2`, `A` and `id` as in the Scenarios examples, `B`, `KB`, `U` and `N` as in the Backup examples. Only U1 has been run, and `F`
is the path of its file. The test has created the empty directory `D + "/restored"`. `Q1`, `Q2` and `Q3` are the paths `one.db`, `two.db` and
`three.db` in it. `R = { backupPath: F, storePath: Q1, backupKey: KB, storeKey: K, maxStoreBytes: 16_777_216 }`, and `R3` is `R` with `storePath: Q3`.
The rows run in order. After RE5 to RE16 nothing is at `Q3`, and no temporary file is left. The changed files of RE9 to RE11 and RE16 are new
files in `D`.

| # | Call | Expected |
|---|---|---|
| RE1 | `restoreStoreBackup(R)` | value `{ bytes: N }`; `D/restored` holds only `one.db`, with mode `0o600` |
| RE2 | `openStore({ ...O, path: Q1 })`, `scenarios.get(id)`, then `close()` | `{ id, revision: 1, document: A }` |
| RE3 | `restoreStoreBackup(R)` again | error `already-exists`; `Q1` is unchanged |
| RE4 | `R` with `storePath: Q2`, after the test has made an empty file at `Q2 + "-journal"` | error `journal-exists`; that file is still there, and nothing is at `Q2` |
| RE5 | `R3` with `backupKey: K2` | error `backup-not-opened` |
| RE6 | `R3` with `backupKey: new Uint8Array(32).fill(7)` | error `same-key` |
| RE7 | `R3` with `storeKey: K2` | error `wrong-store-key` |
| RE8 | `R3` with `backupPath: B + "/none.enc"` | error `backup-missing` |
| RE9 | `R3` with a copy of `F` without its last byte | error `backup-not-opened` |
| RE10 | `R3` with a copy of `F` in which byte 15 (counted from 0) is 2 | error `{ kind: "format-too-new", found: 2, supported: 1 }` |
| RE11 | `R3` with a file that holds `{"_synthetic":true}` | error `not-a-backup` |
| RE12 | `R3` with `maxStoreBytes: N - 1` | error `backup-too-large` |
| RE13 | `R` with `storePath: D + "/not-mounted/app.db"` | error `directory-missing`; that directory does not exist afterwards |
| RE14 | `R` with `storePath: "app.db"` | rejects with `RangeError` |
| RE15 | `R` with `storePath: P` | error `already-exists`; the store at `P` is unchanged |
| RE16 | `R3` with a copy of the store with `user_version` 8 (6 before T128, 7 before T137), sealed by the test with `KB` | error `{ kind: "schema-too-new", found: 8, supported: 7 }` (before T128 6 and 5, before T137 7 and 6) |
| RE17 | `restoreStoreBackup(R3)` | value `{ bytes: N }` |

## Config options

New in T009 (`src/config` schema and `src/config/SPEC.md`; `config/example.json` in the implement
phase):

| Option | Type | Default | Description | Synthetic example |
|---|---|---|---|---|
| `store.tables_dir` | absolute path | absent | Private directory for the downloaded withholding tables, outside the repository. Absent means the instance has no table file (for example with a percentage tax card) | `"/var/lib/example-app/tables"` |

Pinned per income year in `data/facts.json` (public values, the same for every instance, changed only
by pull request after a fact check). The caller passes them as `PinnedTablesSource`:

| Fact | Field | Unit |
|---|---|---|
| `tax.text_tables.<year>.url` | `url` | text |
| `tax.text_tables.<year>.zip_sha256` | `zipSha256` | text |
| `tax.text_tables.<year>.zip_bytes` | `zipBytes` | text (a decimal integer; the facts schema has no byte unit) |
| `tax.text_tables.<year>.entry_name` | `entryName` | text |
| `tax.text_tables.<year>.entry_sha256` | `entrySha256` | text |
| `tax.text_tables.<year>.entry_bytes` | `entryBytes` | text (a decimal integer) |

`timeoutMs` and `maxRedirects` are arguments. The later task that adds the fetch command chooses
where their values come from.

T015 adds no config option. Every value is an argument that the composition root (planner-web's
`run.ts`, T032) passes in. The references are resolved with `src/secret-refs`, and the constants are in
planner-web's `limits.ts`:

| Argument | Type | Comes from | Synthetic example |
|---|---|---|---|
| `OpenStoreOptions.path` | absolute path | `store.path_ref`, resolved | `"/var/lib/example-app/store/app.db"` |
| `OpenStoreOptions.key` | 32 bytes | `store.key_ref`, resolved | `new Uint8Array(32).fill(7)` (tests only) |
| `OpenStoreOptions.busyTimeoutMs` | integer from 0 to 2147483647 | constant `STORE_BUSY_TIMEOUT_MS` | `1_000` |
| `OpenStoreOptions.maxScenarioBytes` | integer ≥ 1 | constant `MAX_SCENARIO_BYTES` | `65_536` |
| `BaselineSourceOptions.path` | absolute path | `planner_web.baseline_path_ref`, resolved | `"/var/lib/example-app/planner/baseline.json"` |
| `BaselineSourceOptions.maxBytes` | integer ≥ 1 | constant `MAX_BASELINE_BYTES` | `1_048_576` |
| `createAccessLinkFile` `path` (T032) | absolute path | `planner_web.access_link_file` (`src/config/SPEC.md`) | `"/run/example-app/access-link"` |

T115 adds no config option either. The config fields for the directory and the key are T117, and the backup command
(`src/backup-command/SPEC.md`, built by T119) passes the arguments:

| Argument of `StoreBackupOptions` | Type | Comes from | Synthetic example |
|---|---|---|---|
| `storePath`, `storeKey` | absolute path, 32 bytes | `store.path_ref` and `store.key_ref`, resolved | as for `openStore` |
| `backupDir` | absolute path | the config (T117) | `"/var/lib/example-app/backups"` |
| `backupKey` | 32 bytes | a secret of its own, named in the config (T117) and resolved | `new Uint8Array(32).fill(9)` (tests only) |
| `now` | `Date` | the clock, read by the command | `new Date("2026-03-10T04:05:06.789Z")` |
| `busyTimeoutMs` | integer from 0 to 2147483647 | a constant of the command | `1_000` |
| `maxStoreBytes` | integer from 1 to 1073741824 | a constant of the command | `16_777_216` |

T116 adds no config option. The command that passes the arguments of `StoreRestoreOptions` is a later task:

| Argument of `StoreRestoreOptions` | Type | Comes from | Synthetic example |
|---|---|---|---|
| `backupPath` | absolute path | the user of the app names the file to the command | `"/var/lib/example-app/backups/store-backup-20260310T040506Z.enc"` |
| `storePath`, `storeKey` | absolute path, 32 bytes | `store.path_ref` and `store.key_ref`, resolved | as for `openStore` |
| `backupKey` | 32 bytes | as for `StoreBackupOptions` | `new Uint8Array(32).fill(9)` (tests only) |
| `maxStoreBytes` | integer from 1 to 1073741824 | the constant of the backup command; a smaller one could refuse the app's own backups | `16_777_216` |

T128 adds no config option and no argument of `openStore`. The loan ids that a caller passes are the configured `loans[].id`
(synthetic example: `"loan-a"`).

T137 adds no config option and no argument of `openStore`. Funds are entered by the user of the app and are not in the config (ADR 0023).

## Out of scope

- Wiring at startup: reading the facts into a `PinnedTablesSource`, calling
  `loadWithholdingTables`, `parseWithholdingTables` and `withholdingRules`. This belongs to the task
  that adds the app's entry point (the composition root).
- A command or schedule that runs `fetchWithholdingTables`, and the values of `timeoutMs` and
  `maxRedirects`. This belongs to a later CLI or maintenance task.
- Automatic fetching at startup; retries; resuming a partial download.
- Choosing which income years to fetch or load (the caller passes one year per call).
- Removing the files of old years.
- Encrypting the table file. Checking or fixing the mode of an existing directory.
- The encrypted SQLite store itself (Schema, Encryption: later tasks). T015 adds the minimal Schema
  and Encryption for scenarios only.
- 2027 tables: their pins are new facts (a facts update, no code change).
- Resolving `secret:<name>` references (`src/secret-refs`, T032).

T015 (Scenarios, Schema, Encryption):
- Resolving `store.path_ref`, `store.key_ref` and `planner_web.baseline_path_ref` (`src/secret-refs`,
  T032); generating or storing the data key; wiring in planner-web's `run.ts` (T032).
- Key rotation and re-encryption; more than one key; a passphrase or KDF beyond HKDF subkeys.
- Tables for transactions, balances, tokens or loan entries; any migration other than 1.
- Backups (added by T115, §Backup), export and import of scenarios; history or undo of old revisions.
- Validating scenario or baseline content (planner's `parseScenario`, planner-web's
  `parseBaseline`); encrypting or writing the baseline file.
- Checking or fixing the modes of existing files and directories; refusing symbolic links in parent
  directories of the baseline path.
- Windows support for the mode and `O_NOFOLLOW` rules (the app runs on Linux).

T061 (Pushed lists):
- Tables for records, balances, tokens or loan entries; any migration other than 2.
- Keeping several lists per account (one per Actual account); removing the lists of accounts that are
  no longer configured; a size limit for a list.
- Wiring: the push command (`src/push-command/SPEC.md`) resolves the references, opens the store and
  calls `get` and `save`.

T064 (Import data):
- The form of the documents, the daily limit, and which raw responses are old enough to delete (ingest).
- Tables for consent sessions, account links, tokens and loan entries; any migration other than 3.
- Deleting records, events or balances; marking events as handled; removing the data of accounts that are no longer
  configured; overwriting the free pages that deleted raw responses leave in the file (their blobs stay sealed).

T070 (Consents):
- The form of the document and every rule about sessions (`src/consent-command/SPEC.md`); any migration other than 4.
- Removing a row; overwriting the free pages that a replaced document leaves in the file (its blob stays sealed).

T109 (Sent alerts):
- Calling it: the alert command, which has its own follow-up tasks (`src/alerts/SPEC.md` § Out of scope).
- Any rule about alerts: which are due or over, and the form of a key (`src/alerts`).
- Removing old keys, a list of past alerts, and storing the time or the text of a message.
- A way to delete, repair or start again with a list that cannot be read (§Open questions); any migration other than 5.
- A new config option: the list has none.

T128 (Loan balances):
- The form of an entry, which one counts and the comparison with the forecast (`src/loans/SPEC.md` § Monthly balances).
- Deleting, replacing or repairing an entry; removing or listing the entries of loans that are no longer in the config.
- The command that enters and shows balances, and any config field.
- Detected loan payments and the figures of the pre-filled tax return; any migration other than 6.
- Any change to the other repositories, to `writeStoreBackup`, `restoreStoreBackup` or the format of a backup.
- Follow-up task: Backup command: name the loan balances after a restore. It adds a line about them to the fixed output of
  `src/backup-command/SPEC.md` §Output of a restore. It is needed before the command that enters balances is used.

T137 (Investment entries):
- The form of an entry, which one counts, and every amount that is computed (`src/investments/SPEC.md`).
- Deleting, replacing or repairing an entry; reading the entries of one fund only.
- Reading a file with entries, the page that enters and shows them, and any config field.
- A check that the list did not change since a caller read it: no revision is kept (§Investment entries, `add`).
- Any migration other than 7. Any change to the other repositories, to `writeStoreBackup`, `restoreStoreBackup` or the format of a backup.
- Follow-up task: Backup command: name the investment entries after a restore. It adds a line about them to the fixed output of
  `src/backup-command/SPEC.md` §Output of a restore. It is needed before the page that enters them is used. One task can add this line and that of
  the loan balances (T128).

T115 (Backup):
- Reading, checking or restoring a backup file (T116, §Restore); the config fields for the directory and the key (T117).
- The command that calls the function, its messages, its values for the busy timeout and the size limit, and its script
  (`src/backup-command/SPEC.md`); a schedule.
- Deleting or replacing old backups, removing a temporary file that a killed call left behind, and copying backups to another place.
- Backing up the config, the secrets, the baseline file or the withholding tables.
- Checking the mode or the place of the directory, for example that it is on another disk or outside this repository.
- Key rotation; any change to the schema, the repositories or what the store holds.
- Follow-up task: Store: test a read error in the backup. It has the type tests-only and builds the tests of BU13 and BU14 (T123).

T116 (Restore):
- Replacing, moving or deleting a store or a journal that exists; creating the directory of the store.
- The command that restores a backup, a follow-up task in `src/backup-command/SPEC.md` § Out of scope. It has the messages, the warnings of "What
  an older store means", the values of the arguments and the script. Choosing a file, for example the newest, belongs there too.
- Restoring single accounts, banks or scenarios; merging a backup with a store; only checking a backup without restoring it.
- Changing the content: correcting the import state, the pushed lists, the consents or the sent alerts after a restore, and any migration.
- Restoring with another store key; key rotation. Any change to the file format or to `writeStoreBackup`.
- Removing a temporary file that a killed call left behind.

T076 (wrong input):
- Any change to the schema, the encryption, stored data or the exported types; other values of the constants that
  callers pass.
- A limit on how long a read of a regular file may take.
- Repair of a stored state that is not valid (ingest).

## Open questions

- Encryption approach [U: decision, owner chose, T015]: field encryption with AES-256-GCM on `node:sqlite`
  (ADR 0011, proposed). Replaces the earlier open question.
- Stability of `node:sqlite` in the pinned Node version, and whether loading it prints an
  `ExperimentalWarning` to stderr [?] (placeholder fact `node.sqlite.stability`; the owner runs
  `pnpm task facts node.sqlite.stability`). A warning is not `console` output, but would appear in
  service logs. If the module is not usable without a flag, ADR 0011 must be revisited.
- Whether SQLite gives its journal file the same mode as the database file [L]. The journal holds
  only ids, revisions and sealed blobs, so a wider mode leaks no document.
- `node:sqlite` error codes for a non-database file and for `SQLITE_BUSY` [U]; the rules map every
  SQLite error to `open-failed` or `storage`, so the implementation need not tell them apart.
- `busyTimeoutMs`, `maxScenarioBytes` and the baseline `maxBytes` are constants in
  `src/planner-web/limits.ts`: settled in T032 [U: decision].
- `PRAGMA busy_timeout` takes 2147483647 and ignores 2147483648 and more without an error [V] (tried on 2026-12-25
  with SQLite 3.54.1). Refusing such a value instead of cutting it to the limit is a decision [U] (T076).
- A file that appears at the access-link path between the check and the rename is replaced [L]. Only
  someone who can already write to that directory can cause this (T032).
- Random 96-bit nonces are safe for far more documents than a single user writes [L]; no counter is
  kept.
- Backup format and key handling: settled in §Backup (T115, ADR 0022) [U: decision].
- `DatabaseSync` has `serialize()` in Node.js 26.13.1, which gives the bytes of the database [V] (tried on 2026-12-28 with a database in
  memory). It is the recommended way to copy, because no unsealed copy then reaches the disk [U]. Whether it gives one state of a store file
  beside another connection that writes is likely, inside a read transaction [L], and not tried; BU9 tests it. If it does not, the copy
  is made in another way that meets the same rules.
- `serialize()` copies a page that it cannot read as zeros, without an error, and the check of the copy misses that in the last page of a long
  document [V] (tried on 2026-12-28 with a synthetic temporary database of SQLite itself, T115). Settled by the check of the store before
  the copy, with free pages as the exception: §Backup, "Pages that cannot be read" [U: decision] (T123).
- How a test brings about a read error in one page, without a change to the code, is not known [?]. BU13 and BU14 name only the behaviour; the
  tests-only task looks for a way. When there is none, that task says so, and the check stays by hand (T123).
- Someone who can write to the backup directory can delete a backup, or give an old one the name of a newer one; the content cannot be
  changed unnoticed [L]. This is accepted, as for the store file [U: decision] (T115).
- A file that another program puts at the final name between the check and the rename is replaced [L]. Two calls of this app cannot do that
  to each other, because both need the same temporary name first (T115).
- After a power cut right after the call, a file system that cannot flush a directory may have lost the name of the new backup [L] (T115).
- A store above 1 GiB cannot be backed up in this way. Ten years of a busy account stay far below that [L]; it is not measured (T115).
- What a restored, older store means for the import state, the pushed lists, the consents and the sent alerts is in §Restore, "What an older store
  means" [L]. Recommended: the restore command names these points, and the guide says to look at the consents first, then to import, to run the
  check command and only then to push [U]. How far back a bank gives transactions is unknown here [?]; it does not change this function (T116).
- A restore needs a file system with hard links at the place of the store. The usual file systems of Linux have them; some for external
  disks do not [L]. Without them the result is `write-failed`, and never a replaced file [U: decision] (T116).
- A call that is killed can leave a file `.store-restore-….tmp`. It holds what the store holds, with the documents still sealed, and does not
  stop a later restore. The user of the app may delete it [U: decision] (T116).
- Someone who can write to the backup directory can offer an old backup under a newer name (see above). `restoreStoreBackup` cannot see
  that, because nothing seals the name or the time [L]. Accepted [U: decision] (T116).
- A journal that appears between step 3 of §Restore and the link is not seen. SQLite makes one only for a store file that exists, and then the link
  fails [L] (T116).
- `deserialize()` of `DatabaseSync` in Node.js 26.13.1 refuses an empty input. With text, reading `user_version` throws; with a zeroed page the
  integrity check throws; and the bytes that were passed in stay unchanged [V] (tried on 2026-12-28 with databases in memory) (T116).
- Read-only file access for config and facts loaders [?].
- Reuse terms of the text-format tables [?] (fact `tax.text_tables.reuse_terms`). Until they are
  known, the file is fetched into private storage and never committed or vendored.
- The pinned values for 2026 [?]: new placeholder facts `tax.text_tables.2026.zip_sha256`,
  `.zip_bytes`, `.entry_name`, `.entry_sha256` and `.entry_bytes`. The owner runs `pnpm task facts`
  on them. The golden-test pin in `tests/golden/sources.json` is for tests only, and its values are
  not copied here by hand.
- The value of fact `tax.text_tables.2026.url` is the URL followed by a description. The composition
  root takes the text before the first white space (T032, `src/planner-web/SPEC.md` § Startup).
- A `bytes` unit for facts, so the sizes are typed when read, is a possible `src/facts` schema change
  [U]. Until then the sizes use unit `text`, and the caller parses them as decimal integers.
- Whether Skatteetaten redirects the download URL [?]. Same-host redirects are allowed, so a move to
  another host needs a facts update.
- Whether the server sends `content-length` [?]. Without it, the streaming cap still applies.
- A `pushed` list only grows, apart from the ids of deleted entries, and is sealed whole on every save
  [L]. Ten years of a busy account stay far below SQLite's limits [L], so no size limit is set (T061).
- A store at version 2 is refused by an older build of the app (`schema-too-new`). Going back to such
  a build needs a backup from before the migration [L] (T061). The same holds for versions 3 (T064), 4 (T070), 5
  (T109), 6 (T128) and 7 (T137).
- `record_key` shows that two rows, for example in two copies of the file, have the same record id, but not the id
  [L]. This is accepted, because a random key per record would need a scan of all rows to find a record (T064).
- `records` opens every record of an account on each call. That is fast enough for ten years of a busy account [L];
  it is not measured (T064).
- Someone who can write to the file can put back an older copy of a row or of the whole file, or delete rows, without
  an error [L]. Sealing shows a changed or moved document, not an old one in its own place. For a state, the old
  revision must be put back too. This holds for scenarios and pushed lists as well, and is accepted, because it needs
  write access to the private data directory [U: decision] (T065). For consents it can bring back a session that was
  already ended, or hide one that is still open; this is accepted for the same reason [U: decision] (T071). For the list of sent
  alerts it can make old alerts go out again, or bring back a key that was over, so that a new alert with that key is not sent;
  this is accepted for the same reason [U: decision] (T109).
- Whether the user of the app needs a way to start again with an empty list of sent alerts when the stored one cannot be read [U].
  Recommended: not now. Until then no alert is sent, and exit code 2 of the alert command says so. Such a way replaces stored data
  that cannot be read, so it is a decision of the user of the app and needs a task of its own (T109).
- The list of sent alerts grows by a few keys per consent and one per gap [L] (`src/alerts/SPEC.md` §What the app remembers) and is
  sealed whole on every save. That stays far below SQLite's limits [L], so no size limit is set (T109).
- Someone who can write to the file can remove the newest entries of a loan, or put a whole older list back, without an error [L]: an older balance
  then counts again. `list` notices only a missing entry before the last one. Accepted for the reason given for the other tables [U: decision] (T128).
- The length of a sealed entry shows about how many digits its amount has, and whether it is a withdrawal [L]. ADR 0011 accepts that sizes are
  visible, and the length of a stored account balance shows the same. No padding is added [U: decision] (T128).
- Whether the user of the app needs a way to go on when an entry cannot be read [U]. Recommended: not now. Until then that loan has no
  balances to compare, and a restore of a backup from before the damage brings them back. Repair changes stored data, so it is a decision of the
  user of the app and needs a task of its own (T128).
- `openStore` migrates a store before the command that opened it does its work, without a backup first, as for every migration [V] (read in
  §Scenarios, "Open"). Migration 6 only adds a table (T128).
- The SQL of migration 6 refuses a number below 1 and a second row with the same loan id and number, and orders by number up to
  `Number.MAX_SAFE_INTEGER` [V] (tried on 2026-12-28 with Node.js 26.13.1 and a database in memory) (T128).
- Someone who can write to the file can remove the newest investment entries, or put the whole older table back, without an error [L]: a corrected or
  withdrawn entry then counts again. `list` notices only a missing entry before the last one. Accepted for the reason given for the other
  tables [U: decision] (T137).
- The length of a sealed investment entry shows about how long its text is, so someone who has the file can guess the kind of an entry, and from that
  about how many funds there are [L]. ADR 0011 accepts that sizes are visible. No padding is added [U: decision] (T137).
- One investment entry that cannot be read stops the overview of every fund, because there is one series [L]. With a series per fund the others would
  still work, but the file would show the number of funds and how many entries each has, and the total would be missing all the same. One series is kept
  [U: decision]. A restore of a backup from before the damage brings the entries back; repair is a decision of the user of the app and needs
  a task of its own (T137).
- `list` opens every investment entry on each call. That is fast enough for some thousands of entries [L]; it is not measured (T137).
- The SQL of migration 7 refuses a number below 1, no number, and a second row with the same number, and orders by number up to
  `Number.MAX_SAFE_INTEGER`. A trigger can refuse one row of a transaction; after `ROLLBACK` none of its rows is there, and another connection
  never saw them [V] (tried on 2026-12-28 with Node.js 26.13.1, SQLite 3.54.1 and a synthetic temporary database) (T137).
