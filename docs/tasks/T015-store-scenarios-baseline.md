---
id: T015
title: Store scenario documents and baseline reader
module: store
type: feature
risk: security
spec: src/store/SPEC.md#scenarios
allow_deps: false
paths: []
created: 2026-12-11
---
## Goal

Implement in `src/store` the two ports that `src/planner-web/SPEC.md` (§ Local server, T007) defines:

- a `ScenarioRepository`: list, get, create, update and remove opaque scenario documents with a
  revision (1 on create, +1 per update), refusing a stale revision with `revision-conflict`. Each
  call is atomic, and the documents are encrypted at rest like other store data;
- a `BaselineSource`: read and parse a plain JSON file at a resolved path, giving `missing`,
  `unreadable` or `invalid-json`. It never writes or creates the file.

Store may not import `planner` or `planner-web`, so it returns objects of the same shape
(structural types). Starts after store's Encryption section is specified.

## Acceptance criteria (copied from the approved SPEC section)

From `src/store/SPEC.md` § Acceptance criteria › Scenarios, Schema and Encryption (T015). The SPEC is
authoritative if the two differ.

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
      `busyTimeoutMs` −1, 1.5 or 2^53; `maxScenarioBytes` 0, −1 or 1.5.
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
      and the `key-check` row exist (POSIX only).
- [ ] S10 An existing directory with mode `0o750` and an existing store file with mode `0o640` keep
      their modes after open (POSIX only).
- [ ] S11 Closing and reopening with the same key gives `ok: true`, and the earlier scenarios are
      there. Reopening with another 32-byte key gives `wrong-key`, and the file bytes are unchanged.
- [ ] S12 A database with `user_version` 2 gives `{ kind: "schema-too-new", found: 2, supported: 1 }`
      and the file bytes are unchanged.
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
      A file without read permission gives `unreadable` (POSIX only; skipped as root).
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

## Progress / hand-off (written by /end-session)

- **Phase and state:** implement phase done; all 7 plan steps implemented, `pnpm check` passes.
  Ready for review (`/review-task`, `/security-pass`, risk `security`).
- **Done (implement phase):** commits "T015: encryption primitives, schema migration 1 and argument
  checks" and "T015: openStore, scenario repository and baseline source". `pnpm test -- src/store`:
  15 files, 469 tests pass (T009 included); no approved test, fixture or helper edited.
- **Next step:** review gate: `/review-task T015` and `/security-pass T015`.
- **Failing checks:** none.
- **Files changed:** `src/store/seal.ts`, `src/store/schema.ts`, `src/store/args.ts`,
  `src/store/open.ts`, `src/store/scenarios.ts`, `src/store/baseline.ts`, `src/store/index.ts`,
  `docs/tasks/T015-store-scenarios-baseline.md`, `docs/STATUS.md`.
- Notes kept open from the plan (no code change): (a) a FIFO at the baseline path blocks
  `O_RDONLY` before `fstat` can refuse it; adding `O_NONBLOCK` would be a later SPEC change.
  (b) Very large valid `busyTimeoutMs` values may be clamped by SQLite's C `int`.

Tests-phase record (kept for the implementer):
- **Stubs:** `src/store/types.ts` (the nine § Scenarios types), `src/store/index.ts` (`openStore`,
  `createBaselineSource` throwing "not implemented"; type re-exports).
- **Helper:** `tests/helpers/scenarios.ts` (temp dirs whose names hold a path marker, synthetic keys
  K, K2 and a distinctive key, documents A and B, raw `node:sqlite` access, snapshots, console guard
  for S38, exact-error and marker checks for S8 and S37; fast-check seed 15015).
- **Test files** (144 fail, all on "not implemented"; 10 pass by design, see below):
  - `src/store/scenarios.exports.test.ts`: S1, S2 (local "Pw" copies of the five port types,
    mutual assignability), S3 (no planner import, no SQLite dependency), S39. Type-level, static and
    data checks pass with the stubs; only "does not throw not implemented" fails.
  - `src/store/scenarios.arguments.test.ts`: S4, S5, S6, S7 (plus symbol, and the argument →
    serialisation → size order), S8. Fails: stubs throw "not implemented" instead of RangeError/TypeError.
  - `src/store/scenarios.open.test.ts`: S9–S14, S18. Fails: "not implemented".
  - `src/store/scenarios.encryption.test.ts`: S15, S16 (also opens blobs and the key check with the
    SPEC's HKDF/AES-GCM/AAD derivation), S17 (plus a blob from another key). Fails: "not implemented".
  - `src/store/scenarios.repository.test.ts`: Synthetic examples › Scenarios rows 1–14, S19–S30, S37.
    Fails: "not implemented".
  - `src/store/scenarios.properties.test.ts`: § Invariants scenario items (model test with and
    without reopen, failed calls change no row, revisions, blob hides text and opens only for its
    key/id/revision). Fails: "not implemented".
  - `src/store/baseline.test.ts`: Synthetic examples › Baseline rows 1–7, S31–S36, S37 for baseline
    errors, baseline invariant (property). Fails: "not implemented".
- The tests-phase SPEC-QUESTION (size checked before the database) was settled when the tests gate
  approved the tests. The plan follows that order.

## Decisions and assumptions (with labels)

- Implement phase [U: decision]: the baseline reader reads in 64 KiB chunks until EOF or
  `maxBytes + 1` bytes, instead of the plan's single `maxBytes + 1` buffer. Same observable
  behaviour; a large valid `maxBytes` (up to 2^53 − 1) no longer makes `Buffer.alloc` throw.
- Implement phase [U: decision]: steps 1–3 and 4–7 were committed as two commits, not one per
  step, because the files depend on each other and were checked together.
- Implement phase [L]: `node -e 'require("node:sqlite")'` on Node 26.13.1 printed no
  `ExperimentalWarning` (local observation; fact `node.sqlite.stability` stays [?]).

- Plan phase [U: decision]: subkeys are derived and copied at open, so the store keeps no reference
  to the caller's key (S18). Create and update return `JSON.parse` of the stored text (S7, S27).
  `TextDecoder` uses `ignoreBOM: true` after one BOM is dropped by hand.
- Plan phase [L]: on Node 26.13.1, `node:sqlite` loaded in this session without a flag or a printed
  warning. This was a local observation, not a primary source, so fact `node.sqlite.stability` stays [?].

- Scope widened (spec phase, owner chose) [U: decision]: T015 also writes store's minimal Schema and
  Encryption sections instead of waiting for a separate task. ADR 0011 (proposed) records the
  approach: `node:sqlite`, per-document AES-256-GCM, HKDF subkeys, key-check record.
- Storage is the built-in `node:sqlite`, no new dependency [U: decision, owner chose]; its stability
  in the pinned Node version is [?] (fact `node.sqlite.stability`).
- The caller passes a raw 32-byte key; no passphrase or KDF beyond HKDF subkeys [U: decision, owner chose].
- A wrong key fails at open (`wrong-key`); a row that fails to decrypt fails the whole `get` or
  `list` call with `storage`, never skipped [U: decision, owner chose].
- Documents are stored as `JSON.stringify` output with a byte cap (`storage` above it); non-JSON
  input throws `TypeError` [U: decision, owner chose].
- Invalid ids, revisions and options throw `RangeError` (programmer errors), because the port types
  have no "invalid" kind and must stay structurally identical [U: decision, owner chose].
- A missing database file and directory are created (`0o600`, `0o700`); a newer schema is refused
  (`schema-too-new`); writes use `BEGIN IMMEDIATE` with a busy-timeout argument [U: decision, owner chose].
- Baseline: absolute path only (`RangeError` otherwise), size cap gives `unreadable`, BOM accepted,
  symlink at the path refused with `O_NOFOLLOW` [U: decision, owner chose].
- Store declares the port types under the same names as planner-web; a type test checks mutual
  assignability against a local copy, since store may not import planner-web [U: decision].
- `src/planner-web/SPEC.md` still says T015 waits for store's Encryption spec; a later planner-web
  task may update that sentence to point at `src/store/SPEC.md` § Scenarios [L].
- Error messages and logs hold ids and counts only, never document contents.
- Tests use temporary directories or databases with synthetic data only.
- Tests phase [U: decision]: the "blob never contains the JSON text" property is checked only for
  JSON texts of at least 8 bytes; a 1–2 byte text ("1", "null") occurs in random bytes by chance.
- Tests phase [U: decision]: S36 and S37 are checked inside each baseline and error test (snapshot
  around every call; `toStrictEqual` on the whole result plus marker search), not in one table.
- Tests phase [U: decision]: the cyclic-document test of S8 routes the cycle through a marker key, so
  rethrowing the native `JSON.stringify` TypeError (whose message names property keys) fails it.
