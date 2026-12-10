---
id: T009
title: Fetch and load the withholding tables for the running app
module: store
type: feature
risk: security
spec: src/store/SPEC.md#withholding-tables
allow_deps: false
paths: []
created: 2026-12-09
---
## Goal

The running app downloads Skatteetaten's text-format withholding tables for an income year and
verifies them against a pinned SHA-256. It stores them in the instance's private data directory,
outside this repository, and loads them at startup so they can be passed to `withholdingRules`
(T003). A missing file or a checksum mismatch gives a typed error, never a silent fallback. The
tables are never committed.

## Acceptance criteria (copied from the approved SPEC section)

From `src/store/SPEC.md` § Acceptance criteria › Withholding tables (T009); the config criteria are
also in `src/config/SPEC.md` § Store tables directory (T009).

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

## Progress / hand-off (written by /end-session)

### Tests phase (test-writer)

- **State:** tests written; `pnpm typecheck`, eslint, biome and `pnpm fixtures:check` pass. New tests:
  248 fail (all with "not implemented" or a wrong value, checked), 36 pass by nature (see below).
- **Stubs:** `src/store/types.ts` (the SPEC types), `src/store/index.ts` (four functions that throw
  "not implemented"; a stub-only `no-unused-vars` disable, removed with the stubs).
  `src/config/types.ts`: `StoreConfig.tables_dir?: string`.
- `tests/helpers/tables.ts`: synthetic zip builder (`node:zlib`, header overrides for the bad-zip
  cases), T from the T003 fixture with CRLF, S/O builders, scripted fake fetch, pull-counting body
  stream (high-water mark 0), temp dirs, dir snapshots. `installGuards()` runs in every table test:
  it fails the test on any `console` call or any global `fetch` call. `errOf()` checks every error
  for leaks (body, header and location markers, table-text lines, zlib and fs error messages).
- `src/store/tables.exports.test.ts`: Exports criterion 1 (four functions, six types, twelve error
  kinds) and Facts (five ids). Fails: the stubs throw. Type and facts-id checks already pass.
- `src/store/tables.boundaries.test.ts`: Exports criterion 2. The static import, network and console
  checks pass on the stubs by nature. The run-time half fails: the stubs throw.
- `src/store/tables.arguments.test.ts`: all Arguments criteria, examples 1, 6 and 16. Also checks
  every pair of bad fields, the order dir → source → options, and the boundaries 2000/2100 and 2^53−1.
  Fails: "not implemented", or not a RangeError.
- `src/store/tables.verify.test.ts`: all Verification criteria, examples 2–5, plus each zip64 marker
  and a truncated deflate stream. Fails: "not implemented".
- `src/store/tables.inflate-cap.test.ts`: the "without allocating more than entryBytes" part. It
  records `node:zlib` decompression calls; each must pass `maxOutputLength` ≤ entryBytes (SPEC
  step 5). Fails: "not implemented".
- `src/store/tables.load.test.ts`: all Load criteria and example 7. Each case snapshots the directory
  (listing, bytes, mtimes, modes). Fails: "not implemented".
- `src/store/tables.fetch.test.ts`: all Fetch criteria and examples 8–15. Timeouts use fake timers
  (`setTimeout`/`clearTimeout`/`setInterval`/`clearInterval`/`Date`) with `timeoutMs` 60 000.
  `failedFetch()` checks the target and the dir listing after every failure. Fails: "not implemented".
- `src/store/tables.properties.test.ts`: the eight Withholding-tables invariants (fast-check, seed
  9009). Fails: "not implemented".
- `src/config/config.store-tables-dir.test.ts`: both Config criteria. Fails because `config/example.json`
  has no `store.tables_dir` and the schema rejects an absolute path. The rejection cases already pass:
  the strict schema rejects the unknown key at the same path.
- Decisions [decision]: `write-failed.path` is the target path `withholdingTablesPath(dir, year)`.
  The declared-size mismatch reports `actual` as the declared size; an inflated-length mismatch
  reports the inflated length. The timeout must use a timer that vitest's fake timers control
  (`setTimeout` + `AbortController`, not `AbortSignal.timeout`), as the AC "(fake timers)" implies.
  Fetch must call the injected function as a property (`options.fetch(...)` or similar). The static
  check forbids only `globalThis.fetch` and similar; a bare `fetch(` is caught at run time.
- Helper behaviour was checked once with a temporary self-test (deleted): the zip builder round-trips
  through `tests/helpers/zip.ts`, the bomb trips `maxOutputLength`, the streams pull only on demand,
  and fake timers drive an AbortController timeout. A scratch reference implementation outside the
  repo was blocked by the guard, so the tests are not yet run against an implementation.
- **Next step:** tests gate (`pnpm task approve T009 tests`), then the plan.

- **Phase and state:** tests done, waiting for the tests gate (`pnpm task approve T009 tests`).
- **Done:** the tests and stubs listed above; commit "T009: hand-off tests". A second session
  re-ran typecheck, fixtures:check and the new tests (248 fail on "not implemented" or the missing
  `store.tables_dir` in `config/example.json`, as listed) and made the commit. Earlier phase: spec
  (commits "T009: hand-off spec", "T009: pin the 2026 text-table checksums and sizes").
- **Next step:** the owner approves the tests gate; then the plan phase.
- **Failing checks:** the new tests fail by design (`pnpm test -- src/store`,
  `pnpm test -- src/config/config.store-tables-dir.test.ts`), so the full `pnpm check` fails until
  the implementation is done. typecheck, lint, format and fixtures:check pass.
- **Files changed:** `src/store/types.ts`, `src/store/index.ts`, `src/config/types.ts`,
  `src/store/tables.{exports,boundaries,arguments,verify,inflate-cap,load,fetch,properties}.test.ts`,
  `src/config/config.store-tables-dir.test.ts`, `tests/helpers/tables.ts`,
  `docs/tasks/T009-fetch-load-withholding-tables.md`, `docs/STATUS.md`.
- No open SPEC-QUESTION. The decisions about the tests are listed above.

## Decisions and assumptions (with labels)

- Follow-up to T003 (see `src/tax/SPEC.md` § Out of scope); depends on T003's
  `parseWithholdingTables` and `withholdingRules` [decision].
- Module `store`: it is the only module that writes to disk, and `src/tax` stays free of I/O
  [decision, owner asked for a recommendation].
- `store` may not import `facts` or `tax`. The caller passes a `PinnedTablesSource` (URL, sizes,
  checksums) in and gets the verified text back. The startup wiring (facts → store → parse →
  `withholdingRules`) is out of scope, for the task that adds the composition root [decision, spec
  gate].
- The pinned values live in `data/facts.json` as facts `tax.text_tables.<year>.zip_sha256`,
  `.zip_bytes`, `.entry_name`, `.entry_sha256` and `.entry_bytes`. They are the same for every
  instance and change only by PR after a fact check [decision, spec gate]. The 2026 entries are
  placeholders (`?`) until `pnpm task facts` fills them. The golden-test pin in
  `tests/golden/sources.json` stays for tests only.
- The pinned sizes bound the download and the inflated entry, so there is no arbitrary limit literal
  [decision, spec gate]. The facts schema has no byte unit, so the sizes use unit `text` for now [U].
- The zip is stored as fetched, byte for byte, at `<dir>/withholding-tables-<year>.zip`, file mode
  0600, a new directory 0700. It is not encrypted: it is public data, and both checksums are
  verified on every load. This is a documented exception to the store's "encrypted at rest"
  invariant [decision, spec gate]. Extraction is in memory with `node:zlib`; no new dependency.
- The download is an explicit step (`fetchWithholdingTables`). Startup only loads and never touches
  the network; a missing or invalid file is a typed error [decision, spec gate].
- Fetch skips the download when a valid file is present. It replaces an invalid file atomically
  (temporary file + rename) only after the new bytes verify. Load never writes [decision, spec gate].
- Network: `https:` only; redirects only to `https:` on the same host and port, up to
  `maxRedirects`; `timeoutMs` covers the whole fetch; one generic `user-agent` header, no cookies or
  credentials. `fetch` is injected [decision, spec gate].
- The directory comes from the new optional instance-config option `store.tables_dir` (an absolute
  path). It is absent when the instance has no table file (a percentage card) [decision, spec gate].
- Reuse terms of the text tables are unknown [?] (fact `tax.text_tables.reuse_terms`), so the
  tables are fetched, never committed or vendored.
- Risk `security` (network fetch, checksum pinning, private storage); the amounts come from the
  T003 lookup [decision].
