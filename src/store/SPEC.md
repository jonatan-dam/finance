# Store: specification

Status: draft, awaiting spec gate (T009: Withholding tables)

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

Encrypted SQLite store for raw responses, transactions, balances, tokens and loan entries. The only
module that touches disk. It also fetches Skatteetaten's text-format withholding tables, checks them
against pinned values and keeps them in the instance's private data directory, outside this repository
(T009, ADR 0008).

## Public API (TypeScript signatures)

All exports go through `src/store/index.ts`.

### Schema

TBD (spec phase)

### Encryption

TBD (spec phase)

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

## Invariants

- Data at rest is encrypted; the key comes from the production machine, never the repo.
  Exception (T009 decision): the withholding-table zip is public data, so it is stored as fetched,
  not encrypted. Its integrity rests on the pinned SHA-256 values, which are checked on every load.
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
- The encrypted SQLite store itself (Schema, Encryption: later tasks).
- 2027 tables: their pins are new facts (a facts update, no code change).
- Resolving `secret:<name>` references.

## Open questions

- Encryption approach (SQLCipher-style page encryption or field encryption) [?].
- Backup format and key handling [?].
- Read-only file access for config and facts loaders [?].
- Reuse terms of the text-format tables [?] (fact `tax.text_tables.reuse_terms`). Until they are
  known, the file is fetched into private storage and never committed or vendored.
- The pinned values for 2026 [?]: new placeholder facts `tax.text_tables.2026.zip_sha256`,
  `.zip_bytes`, `.entry_name`, `.entry_sha256` and `.entry_bytes`. The owner runs `pnpm task facts`
  on them. The golden-test pin in `tests/golden/sources.json` is for tests only, and its values are
  not copied here by hand.
- The value of fact `tax.text_tables.2026.url` is the URL followed by a description. The composition
  root must extract the URL, or a fact check moves the description to `notes` [U].
- A `bytes` unit for facts, so the sizes are typed when read, is a possible `src/facts` schema change
  [U]. Until then the sizes use unit `text`, and the caller parses them as decimal integers.
- Whether Skatteetaten redirects the download URL [?]. Same-host redirects are allowed, so a move to
  another host needs a facts update.
- Whether the server sends `content-length` [?]. Without it, the streaming cap still applies.
