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

- **Phase and state:** plan done, waiting for the plan gate (`pnpm task approve T009 plan`).
  Earlier phases: spec and tests.
- **Plan restarts 1–3 (2026-12-10), cause found and fixed:** the runner's plan postcondition
  (`planStepCount`, which counts every `1.`-style line with up to 3 spaces of indent under
  `## Steps`) counted 11 steps: the 7 steps plus the 4 numbered sub-items in step 3 (zip reader). The
  postcondition failed, and each hand-off restarted the phase. The two earlier re-runs left the plan
  unchanged and did not find the cause. Fix: step 3's sub-items are now bullets `(a)`–`(d)`, with the
  same content. The counter now gives 7. Nothing else in the plan changed. Note for later plans:
  nested numbered lists under `## Steps` count as steps.
- **Done:** `docs/tasks/T009-plan.md`, a 7-step plan: config rule, arguments, zip reader, verify,
  load, fetch, finish. Every acceptance criterion maps to a step and a test file. No code, test or
  SPEC changed. This session changed only the format of step 3's sub-list (see above). Commit
  "T009: hand-off plan". Earlier commits: "T009: hand-off spec", "T009: pin the 2026 text-table
  checksums and sizes", "T009: hand-off tests".
- **Next step:** the runner's plan postcondition should now pass (7 steps). Then the owner approves
  the plan gate, and the implement phase follows `docs/tasks/T009-plan.md` step 1. If the runner
  still reports a failed plan phase, run `pnpm task` again (the restart budget was used).
- **Failing checks:** the approved T009 tests fail by design until the implementation lands
  (`pnpm test -- src/store`, `pnpm test -- src/config/config.store-tables-dir.test.ts`), so
  `pnpm check` fails. Typecheck, lint, format and fixtures:check pass.
- **Files changed:** `docs/tasks/T009-plan.md`, `docs/tasks/T009-fetch-load-withholding-tables.md`.
- Test files and helpers (tests phase): `src/store/tables.{exports,boundaries,arguments,verify,
  inflate-cap,load,fetch,properties}.test.ts`, `src/config/config.store-tables-dir.test.ts`,
  `tests/helpers/tables.ts`. Stubs: `src/store/index.ts` (with a stub-only `no-unused-vars`
  disable that is removed along with the stubs) and `src/store/types.ts`.
- No open TEST-DISPUTE, SPEC-QUESTION or SCOPE line.

## Decisions and assumptions (with labels)

- Tests phase [decision]: `write-failed.path` is the target path `withholdingTablesPath(dir, year)`.
  A declared-size mismatch reports `actual` as the declared size; an inflated-length mismatch reports
  the inflated length. The timeout uses `setTimeout` + `AbortController` (not `AbortSignal.timeout`),
  so vitest's fake timers drive it. Fetch calls the injected function as a property
  (`options.fetch(...)`).
- Plan phase [decision]: the year range 2000–2100 is held in named constants in the store, because
  config keeps its constants private and the store may import only `src/config/index.ts`. A damaged
  central directory gives `no-end-record`. A local header or payload outside the bytes gives
  `inflate`. The redirect checks run in the order no-location, scheme, host, too-many. Every network
  await is raced against the timeout timer.
- `inflateRawSync` with `maxOutputLength` equal to the output length succeeds. One byte more throws
  `ERR_BUFFER_TOO_LARGE`, and a truncated stream throws `Z_BUF_ERROR` [V, run on Node 26,
  2026-12-10].
- The real 2026 zip may use a data descriptor, an archive comment or a local extra field that
  differs from the central one [L]. The plan handles these. A zip64 or multi-entry file would give a
  typed error and need a SPEC change.
- The five `tax.text_tables.2026.*` pins are filled (2026-12-10, `docs/facts-log.md`), so they are
  no longer placeholders.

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
