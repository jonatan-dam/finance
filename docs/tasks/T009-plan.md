# Plan: T009 Fetch and load the withholding tables for the running app

Spec: `src/store/SPEC.md` § Withholding tables (Rules, Acceptance criteria, Invariants, Synthetic
examples); `src/config/SPEC.md` § Validation rules (`store.tables_dir`). Approved tests:
`src/store/tables.{exports,boundaries,arguments,verify,inflate-cap,load,fetch,properties}.test.ts`,
`src/config/config.store-tables-dir.test.ts`, helpers in `tests/helpers/tables.ts`. Tests are frozen.

All new store files sit directly in `src/store/` (the boundaries test allows `./<file>` imports,
`../core/index`, `../config/index` and `node:` built-ins only). Store code imports only `node:path`,
`node:crypto`, `node:zlib`, `node:fs/promises` and its own files. No new dependency.

## Steps (at most 7)

1. **Config `store.tables_dir`**: `src/config/schema.ts`, `config/example.json`.
   In the `store` strict object add `tables_dir` as `.exactOptional()` (the style used elsewhere in
   the schema): a string, non-empty, starts with `/`, no segment equal to `..` (split on `/`), with
   one fixed message such as "tables_dir must be an absolute path with no .. segment". Add
   `"tables_dir": "/var/lib/example-app/tables"` to `store` in `config/example.json`.
   `src/config/types.ts` already has `tables_dir?: string`.
   Done when `pnpm test -- src/config` passes (the new file and every existing config test).

2. **Arguments and path**: `src/store/args.ts`, `src/store/index.ts`.
   - `withholdingTablesPath(dir, year)` = `path.join(dir, \`withholding-tables-${year}.zip\`)`. No check.
   - `checkDir(dir)`: `path.isAbsolute(dir)` and no `..` segment (split on `/` and `\`), else
     `{ kind: "invalid-dir" }`.
   - `checkSource(source)`: fields in type order `year, url, zipSha256, zipBytes, entryName,
     entrySha256, entryBytes`; the first bad one gives `invalid-source` with that field. `year` a
     safe integer in 2000–2100; `url` parses with `new URL` (try/catch, message dropped), protocol
     `https:`, empty `username` and `password`; digests `^[0-9a-f]{64}$`; sizes positive safe
     integers; `entryName` non-empty with no `/`, `\` or `\0`.
   - `checkOptions(options)`: `timeoutMs` positive safe integer, `maxRedirects` non-negative safe
     integer, else `throw new RangeError(...)` (message names the option, no values).
   - Order in every function: dir (load, fetch) → source → options (fetch). An invalid dir or source
     returns its result and does not throw even if the options are bad.
   Done when the invalid-argument cases of `src/store/tables.arguments.test.ts` pass (the valid
   boundary cases pass after steps 3–6).

3. **Zip reader**: `src/store/zip.ts` (pure, no I/O).
   `readSingleEntry(bytes, entryName)` returns either a `bad-zip` reason or
   `{ method, declaredSize, data }` (the compressed bytes as a subarray, no copy):
   - (a) Find the end-of-central-directory record (signature `0x06054b50`) scanning back from
      `length − 22` over at most 22 + 65 535 bytes; a candidate counts only if its comment length
      reaches exactly to the end. None → `no-end-record`.
   - (b) End record: entry counts (`0xFFFF`), central-directory size or offset (`0xFFFFFFFF`) →
      `zip64`. Count ≠ 1 → `entry-count`. The central directory must lie inside the bytes and start
      with `0x02014b50`, else `no-end-record` [decision: a damaged directory is treated like a
      missing end record].
   - (c) Central header: compressed size, uncompressed size or local-header offset `0xFFFFFFFF` →
      `zip64`. Name bytes ≠ `Buffer.from(entryName, "utf8")` (byte compare) → `entry-name`.
      Flag bit 0 → `encrypted`. Method not 0 or 8 → `method`.
   - (d) Local header at the offset: signature `0x04034b50`, data start = offset + 30 + local name
      length + local extra length (the local extra field may differ from the central one), data end
      = start + central compressed size. Any part outside the bytes → `inflate` [decision: the
      payload cannot be read].
   Sizes always come from the central directory, so a data descriptor (flag bit 3) still works.
   Done when it type-checks; exercised by step 4's tests.

4. **Verify**: `src/store/verify.ts`, `src/store/index.ts`.
   `verifyWithholdingZip(bytes, source)`: arguments (source only), then the SPEC order: length ≠
   `zipBytes` → `size-mismatch` zip; `createHash("sha256")` hex ≠ `zipSha256` → `checksum-mismatch`
   zip with the computed hex; `readSingleEntry`; declared size ≠ `entryBytes` → `size-mismatch`
   entry (`actual` the declared size). Method 0: the data is the entry (length ≠ `entryBytes` →
   `size-mismatch` entry). Method 8: `inflateRawSync(data, { maxOutputLength: entryBytes })` in a
   try/catch; any throw (including `ERR_BUFFER_TOO_LARGE` and `Z_BUF_ERROR` for a truncated stream)
   → `bad-zip` `inflate`, the error is dropped. Output length ≠ `entryBytes` → `size-mismatch`
   entry (`actual` the inflated length). Entry SHA-256 ≠ `entrySha256` → `checksum-mismatch` entry.
   Return `new TextDecoder("utf-8").decode(entry)`. Do not copy or mutate `bytes`; accept a plain
   `Uint8Array` (wrap with `Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)` for reads).
   Checked [V, run 2026-12-10 on Node 26]: an output of exactly `maxOutputLength` bytes does not
   throw; one byte more throws `ERR_BUFFER_TOO_LARGE`; a truncated stream throws `Z_BUF_ERROR`.
   Done when `pnpm test -- src/store/tables.verify.test.ts src/store/tables.inflate-cap.test.ts`
   passes.

5. **Load**: `src/store/load.ts`, `src/store/index.ts`.
   `loadWithholdingTables(dir, source)`: `checkDir`, `checkSource`, then `readFile(path)` (no flags
   that write; never `mkdir`, `open` for write, `chmod` or `rm`). Error code `ENOENT` → `missing`;
   any other error → `unreadable`; both with `year` and `path`, never the error message. Then
   `verifyWithholdingZip`. Export a shared internal `loadVerified(path, source)` for step 6.
   Done when `pnpm test -- src/store/tables.load.test.ts` passes.

6. **Fetch**: `src/store/download.ts` (network), `src/store/fetch.ts` (orchestration and write),
   `src/store/index.ts`.
   - Timeout: one `AbortController` and one `setTimeout(timeoutMs)` per call (not
     `AbortSignal.timeout`, so vitest's fake timers drive it). When it fires: `abort()` and resolve a
     shared "timed out" promise. Every await on the network (each `options.fetch(...)` call and each
     `reader.read()`) is `Promise.race`d against it, because a fake fetch may ignore the signal.
     `clearTimeout` in `finally`. An abort-caused rejection maps to `timeout`; any other rejection of
     `options.fetch` → `network`.
   - Request: call `options.fetch(url, { method: "GET", redirect: "manual", signal, headers:
     { "user-agent": USER_AGENT } })` as a property call on `options`. `USER_AGENT` is a fixed
     generic constant (for example `"withholding-tables-fetch/1"`) that names no person, host or
     instance.
   - Redirects (301, 302, 303, 307, 308): no `location` → `no-location`; resolve with
     `new URL(location, currentUrl)` (a parse error → `no-location` [decision]); protocol not
     `https:` → `scheme`; `host` (host and port, lower-cased) ≠ that of `source.url` → `host`;
     redirects already followed = `maxRedirects` → `too-many`. Check order: no-location, scheme,
     host, too-many [decision; the tests name one reason per case]. Compare `URL.host` (host and
     non-default port), so another port or a sub-domain gives `host`. Never touch the redirect body.
     Only those five codes are redirects: 304 and every other non-200 status is `http-status`.
   - Final status ≠ 200 → `http-status`; body not read.
   - `content-length` parses to an integer > `zipBytes` → `size-mismatch` zip (`actual` the header
     value) before `getReader()`. Read `response.body.getReader()` chunk by chunk; when the total
     exceeds `zipBytes`, `reader.cancel()` (not awaited, `.catch` swallowed) and return
     `size-mismatch` with the count so far. On a timeout during a read, cancel the same way. End of
     stream with total ≠ `zipBytes` → `size-mismatch`. Never `arrayBuffer()`/`text()`. A null body
     counts as an empty body.
   - Orchestration `fetchWithholdingTables(dir, source, options)`: arguments; if `loadVerified`
     succeeds → `{ status: "already-present", path }` without calling fetch; otherwise download,
     then `verifyWithholdingZip` on the bytes; only then write.
   - Write: `mkdir(dir, { recursive: true, mode: 0o700 })`; temp path
     `path.join(dir, \`.withholding-tables-${year}.${randomUUID()}.tmp\`)`; `open(tmp, "wx", 0o600)`,
     `writeFile`, `sync`, `close`, `rename(tmp, target)`. Any fs error → `write-failed` with the
     target path; in `finally`, if the rename did not happen, `rm(tmp, { force: true })` with errors
     swallowed. Return `{ status: "fetched", path }`.
   - Errors carry only the fields of `TablesError`; no `console`, no global `fetch`.
   Done when `pnpm test -- src/store/tables.fetch.test.ts src/store/tables.boundaries.test.ts`
   passes.

7. **Finish**: `src/store/index.ts`, `docs/tasks/T009-fetch-load-withholding-tables.md` Progress,
   `docs/STATUS.md`.
   Remove the stub comment and the `no-unused-vars` disable from `index.ts`; it re-exports the
   types and the four functions only. Run the property and export tests and then `pnpm check`.
   Done when `pnpm test -- src/store src/config` and `pnpm check` pass.

## Files to touch

- `src/config/schema.ts`: `store.tables_dir` (optional absolute path, no `..` segment).
- `config/example.json`: `store.tables_dir` with the synthetic value `/var/lib/example-app/tables`.
- `src/store/args.ts` (new): `checkDir`, `checkSource`, `checkOptions`.
- `src/store/zip.ts` (new): end record, central and local header parsing for a single entry.
- `src/store/verify.ts` (new): `verifyWithholdingZip`.
- `src/store/load.ts` (new): `loadWithholdingTables`, internal `loadVerified`.
- `src/store/download.ts` (new): timeout, request, redirects, capped body read.
- `src/store/fetch.ts` (new): `fetchWithholdingTables`, atomic write.
- `src/store/index.ts`: replace the stubs with re-exports; `withholdingTablesPath` here or in
  `args.ts`.
- `docs/tasks/T009-fetch-load-withholding-tables.md` (Progress), `docs/STATUS.md`.

Not touched: `src/store/types.ts` (approved SPEC types), every test file and `tests/helpers/*`,
`src/config/types.ts` (already has `tables_dir?`), SPEC files, `data/`.

## Acceptance criteria

Exports and boundaries
- [ ] `index.ts` exports the names: met by steps 2–7, checked by `src/store/tables.exports.test.ts`.
- [ ] Imports only core, config and `node:`; network only through `options.fetch`: met by steps 2–6
      (imports listed above), checked by `src/store/tables.boundaries.test.ts`.

Arguments
- [ ] `withholdingTablesPath("/d", 2026)`: step 2, `tables.arguments.test.ts`.
- [ ] Relative or `..` dir → `invalid-dir` for load and fetch: step 2, `tables.arguments.test.ts`.
- [ ] Each bad source field → `invalid-source` naming the first bad field: step 2,
      `tables.arguments.test.ts`.
- [ ] `timeoutMs` 0 or `maxRedirects` −1 throws `RangeError`: step 2, `tables.arguments.test.ts`.

Verification
- [ ] Pinned deflate and stored zips → `ok: true` with the text: steps 3–4, `tables.verify.test.ts`.
- [ ] The text parses with `parseWithholdingTables(text, 2026)`: step 4, `tables.verify.test.ts`.
- [ ] Zip length off by one → `size-mismatch` zip: step 4, `tables.verify.test.ts`.
- [ ] One flipped byte → `checksum-mismatch` zip with the actual digest: step 4,
      `tables.verify.test.ts`, `tables.properties.test.ts`.
- [ ] Bad structure → `entry-count`, `entry-name`, `encrypted`, `method`, `zip64`, `no-end-record`,
      `inflate`: steps 3–4, `tables.verify.test.ts`.
- [ ] Declared size ≠ `entryBytes` → `size-mismatch` entry; a bomb is capped: step 4,
      `tables.verify.test.ts`, `tables.inflate-cap.test.ts`.
- [ ] Wrong `entrySha256` → `checksum-mismatch` entry: step 4, `tables.verify.test.ts`.

Load
- [ ] A verified zip loads: step 5, `tables.load.test.ts`.
- [ ] No file → `missing`; a directory → `unreadable`: step 5, `tables.load.test.ts`.
- [ ] A flipped stored byte → `checksum-mismatch` zip, file unchanged: step 5, `tables.load.test.ts`.
- [ ] Missing dir → `missing`, dir not created: step 5, `tables.load.test.ts`.
- [ ] No fetch, no change to the directory: step 5, `tables.load.test.ts`,
      `tables.properties.test.ts`.

Fetch
- [ ] Into an empty dir → `fetched`, byte-identical file, a following load is ok: step 6,
      `tables.fetch.test.ts`.
- [ ] New dir `0o700`, file `0o600`: step 6, `tables.fetch.test.ts`.
- [ ] A valid file present → `already-present`, zero requests: step 6, `tables.fetch.test.ts`,
      `tables.properties.test.ts`.
- [ ] An invalid file present is replaced: step 6, `tables.fetch.test.ts`.
- [ ] `GET`, `redirect: "manual"`, only `user-agent`: step 6, `tables.fetch.test.ts`.
- [ ] Same-host `https:` redirect followed, relative location resolved: step 6,
      `tables.fetch.test.ts`.
- [ ] `host`, `scheme`, `no-location`, `too-many` (also with `maxRedirects` 0): step 6,
      `tables.fetch.test.ts`.
- [ ] Final 404 or 500 → `http-status`: step 6, `tables.fetch.test.ts`.
- [ ] Rejection → `network`; never-resolving fetch and a stalled body → `timeout` (fake timers):
      step 6, `tables.fetch.test.ts`.
- [ ] `content-length` cap, streaming cap with cancel, short body: step 6, `tables.fetch.test.ts`,
      `tables.properties.test.ts`.
- [ ] A download that fails verification writes nothing: step 6, `tables.fetch.test.ts`.
- [ ] After a failed fetch the target is as before and no temporary file is left: step 6,
      `tables.fetch.test.ts`, `tables.properties.test.ts`.
- [ ] Write errors → `write-failed`, no temporary file: step 6, `tables.fetch.test.ts` (POSIX,
      not root).

Errors and logs
- [ ] No body, header values, table text or library message in any error: steps 2–6 (errors built
      only from `TablesError` fields), checked by `errOf()`/`expectNoLeak` in every store test.
- [ ] Nothing written to `console`: steps 2–6, `installGuards()` in every store test and the static
      check in `tables.boundaries.test.ts`.

Config
- [ ] `store.tables_dir` optional, absolute, no `..`; else `invalid-schema` at that path: step 1,
      `src/config/config.store-tables-dir.test.ts`.
- [ ] `config/example.json` carries it and loads; a config without it loads: step 1,
      `src/config/config.store-tables-dir.test.ts`.

Facts
- [ ] The five `tax.text_tables.2026.*` ids exist and `pnpm check` passes: already in
      `data/facts.json` (filled by commit "T009: pin the 2026 text-table checksums and sizes"), so
      nothing to change; checked by `tables.exports.test.ts` and `pnpm check` in step 7.

## Risks

- **The real file's zip layout** [L]: the tests cover only synthetic zips. The real 2026 zip is a
  single entry [L, pinned fact `entry_name`], but it may use a data descriptor (flag bit 3), a local
  extra field that differs from the central one, or an archive comment. Mitigation: sizes come from
  the central directory, the data start uses the local header's own name and extra lengths, and the
  end-record scan allows a comment. If the real file turns out to be zip64 or multi-entry, the load
  fails with a typed error (never a fallback) and the SPEC needs a change; out of scope here.
- **Year range 2000–2100**: `src/config/schema.ts` keeps `MIN_INCOME_YEAR`/`MAX_INCOME_YEAR`
  private, and the store may import only `src/config/index.ts`. Exporting them would change the
  config public API, which the approved config SPEC and exports test do not list. Decision: named
  constants in `src/store/args.ts` with a comment pointing to the config range. It is an input
  sanity range, not a rate, limit or tax value.
- **The timeout with fake timers**: a fake fetch that never resolves ignores the signal, so awaiting
  the promise alone would hang. Mitigation: race every network await against the timer promise
  (step 6). Use `setTimeout`, not `AbortSignal.timeout`, as the tests phase decided.
- **Cancelling a stalled stream**: awaiting `reader.cancel()` on a stream whose pull never settles
  could hang. Mitigation: start `cancel()` without awaiting it and swallow its rejection.
- **The inflate cap**: the inflate-cap test mocks `node:zlib` and needs every decompression call to
  pass `maxOutputLength` ≤ `entryBytes` as the second argument. Mitigation: only `inflateRawSync`
  with an options object; no streaming inflate. Behaviour at the cap checked on Node 26 [V, run
  2026-12-10].
- **Write-failed cases run as non-root only**: `mkdir` into a read-only parent fails `EACCES`; a
  file at `dir` fails `EEXIST` or `ENOTDIR`. All map to `write-failed`. The temporary file name
  starts with `.` and ends in `.tmp`; the tests require an empty listing, so the cleanup in `finally`
  must run on every path after `open`.
- **Mode of the new dir**: `mkdir` modes are masked by the process umask; `0o700` survives a usual
  umask (`022` or `077`) [L]. The SPEC leaves the mode of an existing directory alone.
- **Facts**: the 2026 pins are no longer placeholders (filled 2026-12-10 per `docs/facts-log.md`).
  STATUS still lists them under "Waiting on the owner"; step 7 corrects that line.
- No open SPEC question. Size: 7 steps, one module plus one config rule; fits one session [L].

## Check commands

- `pnpm check:fast` after each step.
- Per step, the test files named in "Done when" (`pnpm test -- <file>`).
- `pnpm test -- src/store src/config` and `pnpm check` before `/end-session`.
