# Plan: T015 Store scenario documents and baseline reader

Spec: `src/store/SPEC.md` § Schema, § Encryption, § Scenarios (Rules), § Invariants (T015 items),
§ Synthetic examples › Scenarios, Baseline. Approved tests: `src/store/scenarios.*.test.ts` (6 files),
`src/store/baseline.test.ts`, helper `tests/helpers/scenarios.ts` (frozen; not edited).
Type `feature`, risk `security`, `allow_deps: false`: no new dependency (`node:sqlite`,
`node:crypto`, `node:fs` only).

## Steps (at most 7)

1. **Encryption primitives**: new `src/store/seal.ts`. `deriveSubkeys(key)` → `{ keyCheck, scenario }`
   (HKDF-SHA256 via `hkdfSync`, empty salt, 32 bytes, the two SPEC info strings; returns fresh
   `Buffer` copies, keeps no reference to the caller's key). `sealBlob(subkey, plaintext, aad)` →
   `0x01 ‖ nonce(12, randomBytes) ‖ ciphertext ‖ tag(16)`. `openBlob(subkey, blob, aad)` →
   plaintext bytes or `null` for a format byte ≠ `0x01`, length < 29, or a tag that fails (all
   decipher errors caught, no message kept). `scenarioAad(id, revision)` =
   `"scenario\0" + id + "\0" + String(revision)`; `KEY_CHECK_AAD` = `"key-check"`. Format values
   (format byte, nonce and tag lengths, info strings, key-check plain text) are named constants.
   Done when `pnpm typecheck` passes.

2. **Schema and migration**: new `src/store/schema.ts`. Exports `SUPPORTED_SCHEMA_VERSION = 1`,
   the migration-1 SQL exactly as in SPEC § Schema, `KEY_CHECK_NAME = "key-check"`, and
   `runMigration1(db, keyCheckSubkey)`: inside one `BEGIN IMMEDIATE` transaction it re-checks that
   `user_version` is 0 and `sqlite_master` is empty (another opener may have migrated meanwhile;
   if so it commits nothing and lets the caller re-read), creates both tables, inserts the sealed
   key-check row, sets `PRAGMA user_version = 1`, and commits; any error rolls back. A migrations
   list indexed by version is enough (only migration 1 exists). Done when `pnpm typecheck` passes.

3. **Argument checks and serialisation**: extend `src/store/args.ts` (new functions next to the T009
   ones, which stay unchanged). `checkAbsolutePath(path, name)` (string, `isAbsolute`, no `..`
   segment split on `/` and `\`), `checkKey` (`instanceof Uint8Array`, length 32),
   `checkNonNegativeSafeInteger` / `checkPositiveSafeInteger`, `checkScenarioId`
   (`^[a-z0-9][a-z0-9-]{0,63}$`, string type checked first), `checkRevision` (safe integer ≥ 1).
   Each throws `RangeError` whose message names the argument only. `serialiseDocument(doc)`: calls
   `JSON.stringify` inside `try`; a throw or an `undefined` result throws a **new** `TypeError`
   with a fixed message (never rethrow the native error: its message names property keys, S8).
   Done when `pnpm typecheck` passes.

4. **`openStore`**: new `src/store/open.ts`; `index.ts` re-exports it in place of the stub. An
   `async` function, so argument throws become rejections (S4). Order per SPEC § Open: (1) checks
   from step 3, before any disk access; (2) `mkdirSync(dirname, { recursive: true, mode: 0o700 })`,
   then `openSync(path, "wx", 0o600)` + `closeSync`, tolerating only `EEXIST`; no `chmod` of
   anything existing; (3) `new DatabaseSync(path)` and `PRAGMA busy_timeout = <validated int>`;
   (4) read `user_version` (this first statement is where a non-database file fails, so steps
   2–4 share one `try` that maps every error to `open-failed`); > supported → `schema-too-new`
   `{ found, supported }`; 0 with any `sqlite_master` table → `corrupt` `unknown-tables`; 0 and
   empty → `runMigration1`; (5) derive subkeys, read the `key-check` row: absent → `corrupt`
   `missing-key-check`; `openBlob` fails or text differs → `wrong-key`; (6) on every error after
   the database was opened, close it before returning. Returns `{ scenarios, close }` where
   `close` is idempotent (closed flag; `db.close()` errors swallowed). No `console`, no library
   message in any result. Done when `pnpm test -- src/store/scenarios.open.test.ts` passes and the
   S4 cases of `scenarios.arguments.test.ts` pass.

5. **Scenario repository**: new `src/store/scenarios.ts`, `createScenarioRepository(state)` used
   by step 4 (`state` holds the db, the scenario subkey, `maxScenarioBytes` and the closed flag).
   Every method is `async`. Order per SPEC: id/revision checks (throw) → `serialiseDocument`
   (throw) → size (`Buffer.byteLength(text, "utf8") > maxScenarioBytes` → `storage`) → closed flag
   (`storage`) → database. Writes: `BEGIN IMMEDIATE`; `SELECT revision`; `create`: row present →
   `already-exists`, else insert revision 1 sealed with `scenarioAad(id, 1)`; `update`: absent →
   `not-found`, stored ≠ revision → `revision-conflict`, `revision + 1 > MAX_SAFE_INTEGER` →
   `storage`, else `UPDATE` revision + 1 with a fresh seal for the new revision (old blob not
   opened); `remove`: same checks, then `DELETE` → `ok: true, null`; `COMMIT`. Reads (`get`,
   `list ORDER BY id`) open each blob with its row's id and revision; any open failure, a
   `JSON.parse` failure, or a stored revision that is not a safe integer ≥ 1 fails the whole call
   with `storage`. Returned documents are `JSON.parse` of the opened text (fresh per call; the
   create/update result is also parsed from the stored text, so `{ a: undefined, b: 1 }` comes
   back as `{ b: 1 }` and later input mutation cannot leak in). Every caught error →
   `{ kind: "storage" }`, with `ROLLBACK` if `db.isTransaction`. Done when
   `pnpm test -- src/store/scenarios.repository.test.ts src/store/scenarios.encryption.test.ts
   src/store/scenarios.properties.test.ts src/store/scenarios.arguments.test.ts` passes.

6. **Baseline source**: new `src/store/baseline.ts`; `index.ts` re-exports `createBaselineSource`
   in place of the stub. Checks path and `maxBytes` synchronously (`RangeError`, no disk). The
   returned `async` source per SPEC § Baseline: `fs/promises.open(path, O_RDONLY | O_NOFOLLOW)`;
   `ENOENT` → `missing`, any other error → `unreadable`; `fstat`: not `isFile()` or
   `size > maxBytes` → `unreadable`; read in a loop into a `maxBytes + 1` buffer until EOF or
   full; more than `maxBytes` → `unreadable`; `finally` closes the handle. Drop one leading
   `EF BB BF`, then decode with `new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })`
   (`ignoreBOM: true` so a second BOM is not silently dropped too); decode or `JSON.parse` failure
   (empty text included) → `invalid-json`; else `ok: true` with the value. Nothing cached between
   calls; no write, create, chmod or rename anywhere. Done when
   `pnpm test -- src/store/baseline.test.ts` and the S5 cases pass.

7. **Exports, boundaries and full check**: `src/store/index.ts` exports `openStore`,
   `createBaselineSource` and the nine types (already declared in `types.ts`; drop the stub
   functions and their eslint-disable comments). Confirm every new file imports only `./…`,
   `../core/index.js` and `node:` built-ins; no `package.json` change; `data/facts.json` already
   has `node.sqlite.stability`. Update the header comment of `index.ts`. Done when
   `pnpm test -- src/store` passes in full (T009 tests included) and `pnpm check` passes.

## Files to touch

- `src/store/seal.ts` (new): HKDF subkeys, AES-256-GCM seal/open, AAD builders.
- `src/store/schema.ts` (new): `SUPPORTED_SCHEMA_VERSION`, migration 1, key-check row.
- `src/store/args.ts`: new argument checks and `serialiseDocument`; T009 functions unchanged.
- `src/store/open.ts` (new): `openStore`, `Store` object, `close`.
- `src/store/scenarios.ts` (new): the `ScenarioRepository` implementation.
- `src/store/baseline.ts` (new): `createBaselineSource`.
- `src/store/index.ts`: replace the two stubs with re-exports; type exports unchanged.
- `docs/tasks/T015-store-scenarios-baseline.md` (Progress), `docs/STATUS.md` (at /end-session).

Not touched: approved tests, `tests/helpers/scenarios.ts`, `src/store/types.ts` (types already
match the SPEC), `src/store/SPEC.md`, `package.json`, `data/`, `config/example.json` (T015 adds no
config option).

## Acceptance criteria

- [ ] S1 exports: step 7; `scenarios.exports.test.ts`, `pnpm typecheck`.
- [ ] S2 port types mutually assignable: already true (types.ts); step 7; `scenarios.exports.test.ts`.
- [ ] S3 boundaries, no new dependency: steps 1–7 (imports), step 7; `tables.boundaries.test.ts`,
      `scenarios.exports.test.ts`.
- [ ] S4 `openStore` RangeError, nothing on disk: steps 3, 4; `scenarios.arguments.test.ts`.
- [ ] S5 `createBaselineSource` sync RangeError: steps 3, 6; `scenarios.arguments.test.ts`.
- [ ] S6 invalid id/revision RangeError, rows unchanged: steps 3, 5; `scenarios.arguments.test.ts`.
- [ ] S7 non-JSON TypeError; `undefined` property dropped: steps 3, 5; `scenarios.arguments.test.ts`.
- [ ] S8 no bad value in messages: step 3 (fixed messages, fresh TypeError); `scenarios.arguments.test.ts`.
- [ ] S9 new dir 0o700, file 0o600, schema, key check: steps 2, 4; `scenarios.open.test.ts`.
- [ ] S10 existing modes kept: step 4 (no chmod); `scenarios.open.test.ts`.
- [ ] S11 reopen ok / `wrong-key`, file unchanged: steps 1, 4; `scenarios.open.test.ts`.
- [ ] S12 `schema-too-new`, unchanged: step 4; `scenarios.open.test.ts`.
- [ ] S13 `corrupt` `unknown-tables` / `missing-key-check`: step 4; `scenarios.open.test.ts`.
- [ ] S14 `open-failed` cases: step 4; `scenarios.open.test.ts`.
- [ ] S15 no marker or key bytes in any file: steps 1, 5; `scenarios.encryption.test.ts`.
- [ ] S16 blob format and fresh nonce: step 1; `scenarios.encryption.test.ts`.
- [ ] S17 tampered or moved blob → `storage` from get and list: steps 1, 5; `scenarios.encryption.test.ts`.
- [ ] S18 caller may zero the key: steps 1, 4 (subkeys derived and copied at open); `scenarios.open.test.ts`.
- [ ] S19–S24 list/create/update/remove semantics: step 5; `scenarios.repository.test.ts`.
- [ ] S25 size cap (UTF-8 bytes, before the database): step 5; `scenarios.repository.test.ts`,
      `scenarios.arguments.test.ts` (order).
- [ ] S26 revision overflow → `storage`: step 5; `scenarios.repository.test.ts`.
- [ ] S27 returned and input documents isolated: step 5; `scenarios.repository.test.ts`.
- [ ] S28 after `close()` → `storage`; double close: steps 4, 5; `scenarios.repository.test.ts`.
- [ ] S29 two stores on one file: step 5 (no caching of rows); `scenarios.repository.test.ts`.
- [ ] S30 busy lock with timeout 0 → `storage`, row unchanged: steps 4, 5; `scenarios.repository.test.ts`.
- [ ] S31–S36 baseline: step 6; `baseline.test.ts`.
- [ ] S37 error JSON has only typed fields, no markers: steps 4–6 (literal error objects only);
      `scenarios.repository.test.ts`, `baseline.test.ts`, helper `expectError`.
- [ ] S38 no console output: steps 4–6; console guard in every test file (`installGuards`).
- [ ] S39 fact `node.sqlite.stability` exists: already present; step 7 `pnpm check`.
- [ ] § Invariants (model test with reopen, failed calls change nothing, revisions, blob hiding):
      steps 1, 5; `scenarios.properties.test.ts`, `baseline.test.ts` (property).

## Risks

- `node:sqlite` stability in the pinned Node [?] (fact `node.sqlite.stability`, still a placeholder).
  In this session `require("node:sqlite")` on Node 26.13.1 loaded without a flag and printed no
  warning [L] (local observation, not a primary source). If the implementer sees an
  `ExperimentalWarning` or a flag requirement, stop and record it; ADR 0011 then needs revisiting.
- A non-database file: `DatabaseSync` opens lazily, so the failure shows at the first statement
  [L]. Mitigation: the constructor, `busy_timeout` and `user_version` read share one `try` →
  `open-failed`.
- INTEGER columns come back as JS `number` by default (`readBigInts` off) [L]. Mitigation: a stored
  revision that is not a safe integer ≥ 1 gives `storage` rather than a wrong value.
- `PRAGMA busy_timeout` cannot take a bound parameter, so the value is interpolated. Safe because it
  is validated as a non-negative safe integer first. SQLite stores the timeout as a C `int` [L]; very
  large valid values may be clamped or wrap. No test covers this; record it as a follow-up note, not a
  code change.
- Leaking values through errors: never pass a caught error's message, or `String(err)`, into a
  result or a thrown error. Map to fixed kinds and messages only. The native `JSON.stringify`
  TypeError must not be rethrown (S8 tests a marker in a property key).
- Partial writes: every write path wraps `BEGIN IMMEDIATE … COMMIT` in `try` with `ROLLBACK` if
  `db.isTransaction`. Size and serialisation checks run before `BEGIN`, so they never open a
  transaction.
- Concurrent first open by two processes: migration re-checks emptiness inside its `BEGIN IMMEDIATE`
  (step 2), so the second opener does not try to run migration 1 a second time.
- Directory and file modes: `mkdir`/`open` modes are reduced by the umask, never widened [L]. That is
  enough for 0o700/0o600 under the usual umasks; the tests set the expectations. No `chmod` of
  existing entries (S10; SPEC Out of scope).
- Baseline FIFO or device at the path: `O_RDONLY` on a FIFO with no writer blocks before `fstat`
  can refuse it [L]. The SPEC lists only `O_RDONLY | O_NOFOLLOW`. Implement as specified and record
  adding `O_NONBLOCK` as an open question for a later SPEC change [U: decision].
- BOM handling: a default `TextDecoder` also strips a BOM, which would accept a double BOM. Use
  `ignoreBOM: true` after dropping one BOM by hand.
- The SPEC-QUESTION from the tests phase (size checked before the database) was settled by the
  tests gate approval; the plan follows the approved tests and the SPEC order.
- No rate, limit or tax literal: the only literals are format constants (schema version, format
  byte, nonce and tag lengths, HKDF info strings, key-check text, id pattern). Each one is a named
  constant with a comment, as T009 did for its year range.
- Scope: 6 new or changed source files fit one implementer session; no split needed.

## Check commands

- `pnpm check:fast` after each step; the step-specific `pnpm test -- <file>` named under "Done when".
- `pnpm test -- src/store` after steps 5–7 (T009 tests must stay green).
- `pnpm check` before /end-session.
- Then `/review-task` and `/security-pass` (risk `security`).
