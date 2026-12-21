# Plan: T061 Actual sync: store the pushed list and wire the push run behind a command function

Spec: `src/store/SPEC.md` §Pushed lists (PL1–PL6, amends S1, S9, S12, examples 1 and 13) and
`src/push-command/SPEC.md` §Push command (PC1–PC11). The approved tests are frozen; the stubs are
`src/push-command/index.ts`, `src/push-command/types.ts`, and `Store.pushedLists` (optional in the stub) in
`src/store/types.ts`.

## Steps (at most 7)
1. Store schema version 2 and the open order: `src/store/schema.ts`, `src/store/seal.ts`, `src/store/open.ts`.
   Done when `pnpm test -- src/store/scenarios.open.test.ts src/store/scenarios.repository.test.ts` passes, along
   with the PL2 tests in `src/store/pushed-lists.test.ts`.
   - `SUPPORTED_SCHEMA_VERSION = 2`. `runMigration1` must write `PRAGMA user_version = 1` (a named constant), not
     `SUPPORTED_SCHEMA_VERSION`. Otherwise a new store skips migration 2.
   - Add `MIGRATION_2_SQL` (exactly the SPEC's `CREATE TABLE pushed_lists ...`) and `runMigration2(db)`. Like
     `runMigration1`, it runs inside `BEGIN IMMEDIATE`, reads `user_version` again (if it is already 2 or more,
     because another connection migrated, roll back and return), creates the table, sets `user_version` to 2 and
     commits. On any error it rolls back and rethrows.
   - `seal.ts`: a third subkey `pushedList` (HKDF info `"finance-store/pushed-list/v1"`) in `deriveSubkeys`, and
     `pushedListAad(accountId)` = UTF-8 of `"pushed-list\0" + accountId`.
   - `open.ts` order: arguments, file, busy timeout. Version 0 runs migration 1 (as now). Above the supported
     version gives `schema-too-new`. Then the **key check**, and only then the missing migrations
     (`version < 2` → `runMigration2`). An error there closes the database and gives `open-failed`. Running the
     key check first keeps the frozen S11 (wrong key: directory unchanged) and S13 (no key-check row: file
     unchanged) tests green for a version-1 store (see Open questions).
2. Pushed list repository: new `src/store/pushed-lists.ts`, plus `src/store/scenarios.ts`, `src/store/types.ts`,
   `src/store/open.ts` and `src/store/args.ts`. Done when `pnpm test -- src/store` passes (PL1–PL6, the
   Pushed lists properties, and all earlier store tests).
   - Move the `read` and `write` transaction helpers of `scenarios.ts` into a small shared file (for example
     `src/store/calls.ts`) that both repositories use. Scenario behaviour must not change; the existing scenario
     tests check that. `StoreState` gains `pushedListKey`.
   - Arguments, checked before anything else and rejecting with a `RangeError` whose message names only the
     argument: `accountId` matches `^[a-z0-9][a-z0-9-]*$`; `actualAccountId` is a non-empty string; `ids` (save
     only) is an array of strings in strictly ascending `<` order (the empty array is allowed). Then
     `state.closed` gives `storage`.
   - `save`: build the text `JSON.stringify({ actualAccountId, ids })` in that key order, synchronously before any
     await, so that a later change to the input cannot reach the store. Seal it with `pushedListAad(accountId)`,
     then `INSERT ... ON CONFLICT(account_id) DO UPDATE SET document = excluded.document` inside the shared write
     helper. Result: `{ ok: true, value: null }`.
   - `get`: no row gives `[]`. The blob must open and decode as fatal UTF-8 and `JSON.parse`, and the result must
     be exactly an object with the two keys: a non-empty string `actualAccountId` and strictly ascending string
     `ids`. Anything else gives `storage`. Another `actualAccountId` gives `[]`; otherwise a fresh copy of `ids`.
     Zero the plain-text buffer after decoding, as `openRecord` does.
   - Make `Store.pushedLists` required in `types.ts` (remove the stub comment), and wire
     `createPushedListRepository(state)` in `open.ts`.
3. Push command limits, arguments and the records file: new `src/push-command/limits.ts`, `arguments.ts` and
   `records.ts`. Done when the pure functions type check. Their tests run through `runPushCommand` in step 6.
   - `limits.ts`: `MAX_RECORDS_FILE_BYTES = 16_777_216`, `STORE_BUSY_TIMEOUT_MS = 1_000`, and
     `MAX_SCENARIO_BYTES = 262_144`. These are technical constants that the SPEC leaves to the plan, the same values
     as planner-web; they are not rates or limits from data/.
   - `arguments.ts`: walk `args` once. `--preview` is allowed at most once. `--records` is allowed exactly once and
     takes the next argument. Everything else is a refusal with the usage message: anything unknown, `--records=…`,
     an empty string, a missing value, or no `--records`. Then make the source with `createBaselineSource({ path,
     maxBytes: MAX_RECORDS_FILE_BYTES })` inside a `try`. Its `RangeError` (not absolute, or a `..` segment) becomes
     the path message. This reuses store's own path rule, and the module needs no `node:path` (PC1).
   - `records.ts`: rules 1 to 5 in SPEC order. Rule 4 is checked for every item before rule 5, and each message
     uses the item's position `<i>`. Exact key sets; `amount` must pass core's `isMoney` (a safe integer), which
     also gives the `Money` type. Dates, booking dates and repeated ids are left to `planPush`. The result is the
     typed `PushRecord[]` in file order, plus each record's file position for the summary.
4. Output lines: new `src/push-command/output.ts` (pure). Done when it type checks; the PC8 and C1–C11 line
   checks run in step 7.
   - `callLine(entry: PushLogEntry)`: `call <step>, account <id|->, count <n|->, error <kind|->`.
   - Summary lines in the §Output order. A `server version` line when the version is not null. Then one line per
     configured account in config order, taken from `run.accounts` or `run.issues` by `accountId`. Kept counts
     follow the fixed reason order (`duplicate`, `locked`, `split`, `transfer`, `deleted`), and only counts above
     0 are shown. An `invalid` line gives the record's file position: map the account's own index to the file
     position kept from step 3. `invalid-date` with source `target` gives `start date`.
   - Problem lines after `finance push: `: `run stopped at …`, `close failed: …`,
     `<id>: pushed list not saved: <kind>`, `stopped by a signal`, `unexpected error`, and the refusal messages of
     §Messages.
   - Safe `out` and `err` wrappers that ignore an exception from the injected function.
5. Command steps 1 to 9: new `src/push-command/command.ts`, which `index.ts` re-exports (replacing the stub). Done
   when `pnpm test -- src/push-command/push-command.arguments.test.ts src/push-command/push-command.records.test.ts src/push-command/push-command.refusals.test.ts`
   passes.
   - At the start, register `io.stopped.then(onSignal, () => undefined)` once. It sets a `signalled` flag and,
     during the run, calls close (step 6). Step 8 reads the flag. Earlier steps await (`openStore`, `get`), so a
     `stopped` that has already resolved is seen by step 8.
   - Config (`configPathFromEnv`, `loadConfig`; each line of `formatConfigIssues(...).split("\n")` is its own
     refusal line), records file, "nothing to do" (prints `no account is mapped to Actual`, returns 0 before
     secrets or store), secrets in the SPEC's order (the first error gives `formatSecretError`), and `openStore`
     with the key zeroed in a `finally`. From here a `try/finally` closes the store. Then `get` per mapped account
     (any error, or a rejection, gives `store: pushed lists: <kind>` and 1), the stop before the run, and
     `createClient` in a `try` (a throw gives `unexpected error` and 1).
   - Any exception before step 9 gives `unexpected error` and 1. The outer function catches everything and never
     rejects.
6. Run, stop signal, saves and exit code: `src/push-command/command.ts`. Done when
   `pnpm test -- src/push-command/push-command.wiring.test.ts src/push-command/push-command.exit-codes.test.ts`
   passes.
   - Wrap the client in a guard that passes every call through and records `opened` (open was called) and
     `closedByRun` (runPush called close). Give the guard to `runPush`, with the accounts in config order (records
     in file order, the saved list or `[]` without `actual`), `{ mode, maxDeletes: actual.max_deletes_per_account }`,
     and `log` = `err(callLine(entry))`.
   - `onSignal` during the run: if close has not yet been called by anyone, call the inner `close()` once, at
     once, without awaiting the call in progress. Log its `call close` line when it answers, and await that
     promise before the summary. A signal after `runPush` has resolved only sets the flag.
   - If `runPush` throws: print `unexpected error`; if `opened && !closedByRun`, call close (catching errors). The
     result is 2.
   - Saves (push mode only): for each `done` outcome in order, `save(accountId, config actual.account_id,
     pushed)`. An error result prints `<id>: pushed list not saved: <kind>`; a rejection prints `unexpected error`.
     Either counts as a failed save, and the remaining saves still run.
   - Exit code: 0 only when `stopped` is null, `closeError` is null, no signal came, every outcome is `done` (push)
     or `planned` (preview), every issue is `unmapped`, and every save succeeded. Otherwise 2.
7. Whole module and the gates: no new files, only fixes inside the files above. Done when
   `pnpm test -- src/push-command src/store` passes, including the examples (C1–C11), PC8 output, PC1 exports
   and the Push command properties, and `pnpm check` is green.
   - Look for a stray `process.`, `console.`, `fetch(` or `import.meta` in the module (PC1 test). Only
     `./x.js` and the five index imports are allowed.
   - Update the Progress section of the task file and `docs/STATUS.md` at `/end-session`.

## Files to touch
- `src/store/schema.ts`: version 2, migration 2, and migration 1 writing version 1.
- `src/store/seal.ts`: the pushed-list subkey and associated data.
- `src/store/open.ts`: key check before migration 2, run migration 2, wire `pushedLists`.
- `src/store/calls.ts` (new): the shared read and write transaction helpers.
- `src/store/scenarios.ts`: use the shared helpers; `StoreState` gains `pushedListKey`.
- `src/store/pushed-lists.ts` (new): `createPushedListRepository`.
- `src/store/args.ts`: argument checks for account id, Actual account id and ids (or keep them in
  `pushed-lists.ts`).
- `src/store/types.ts`: `Store.pushedLists` required.
- `src/push-command/limits.ts`, `arguments.ts`, `records.ts`, `output.ts`, `command.ts` (new).
- `src/push-command/index.ts`: re-export `runPushCommand` from `command.ts` and the type `PushCommandIo`.
- `docs/tasks/T061-actual-sync-push-command.md` (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] PL1 type export and `pushedLists`: step 2; `src/store/pushed-lists.test.ts`, `src/store/scenarios.exports.test.ts`
- [ ] PL2 version 2, migration from 1, version 3 refused, existing table gives `open-failed`: step 1;
      `src/store/pushed-lists.test.ts`, `src/store/scenarios.open.test.ts`, `src/store/scenarios.repository.test.ts`
- [ ] PL3 get/save behaviour and copies: step 2; `src/store/pushed-lists.test.ts`, `src/store/pushed-lists.properties.test.ts`
- [ ] PL4 no plain text on disk, fresh nonce, bound blobs, strict documents: steps 1–2; `src/store/pushed-lists.test.ts`,
      `src/store/pushed-lists.properties.test.ts`
- [ ] PL5 `RangeError` for bad arguments, nothing written, `storage` after close: step 2; `src/store/pushed-lists.test.ts`
- [ ] PL6 examples P1–P9: steps 1–2; `src/store/pushed-lists.test.ts`
- [ ] PC1 exports and imports: steps 3–5, 7; `src/push-command/push-command.exports.test.ts` (no `package.json` change: review)
- [ ] PC2 arguments: steps 3, 5; `src/push-command/push-command.arguments.test.ts`
- [ ] PC3 records file rules: steps 3, 5; `src/push-command/push-command.records.test.ts`
- [ ] PC4 nothing mapped, config, secrets, store, lists: step 5; `src/push-command/push-command.refusals.test.ts`
- [ ] PC5 client options and run arguments: step 6; `src/push-command/push-command.wiring.test.ts`
- [ ] PC6 saves in push, none in preview, new mapping, second run: step 6; `src/push-command/push-command.wiring.test.ts`
- [ ] PC7 stop signal during and before the run: steps 5–6; `src/push-command/push-command.exit-codes.test.ts`
- [ ] PC8 output forms and no markers: steps 4, 6; `src/push-command/push-command.output.test.ts`
- [ ] PC9 exit codes: step 6; `src/push-command/push-command.exit-codes.test.ts`
- [ ] PC10 never rejects, close after open: steps 5–6; `src/push-command/push-command.exit-codes.test.ts`,
      `src/push-command/push-command.properties.test.ts`
- [ ] PC11 examples C1–C11: step 7; `src/push-command/push-command.examples.test.ts`

## Risks
- `runMigration1` writes `user_version = SUPPORTED_SCHEMA_VERSION` today. Left as it is, a new store would land on 2
  without the `pushed_lists` table. Mitigation: step 1 writes a literal migration number (named constant); PL2 and
  S9 check the tables [V: `src/store/schema.ts`].
- Running migration 2 before the key check would change the file of a version-1 store with a wrong key or without a
  key-check row, and the frozen tests would fail (S11 example 12, S13). Mitigation: key check first (step 1)
  [V: `src/store/scenarios.open.test.ts` lines 138–146 and 208–216].
- A signal that fires inside the `log` of the last `close` must still give 2 (exit-codes test "a signal after the
  last client call"). Mitigation: the `stopped.then` handler is registered at the start, and its job is queued
  before `runPush`'s own continuation, so the flag is set before the exit code is chosen [L: Promise job order].
- The command's own close on a signal and `runPush`'s close may both reach the client (at most two `close` calls;
  the tests allow this). Mitigation: the guard skips the signal close when close was already called. A failure of
  the signal close is only logged; `closeError` comes from `runPush` [U: decision].
- The call line of the signal close: the SPEC says "one line per client call, close included". The plan logs it too
  [U: decision]; no frozen test counts lines in the signal case.
- Moving the transaction helpers touches `scenarios.ts` in `store`, which is on the ultrareview list. Mitigation:
  move the code without changing it; all scenario tests must stay green. The owner runs ultrareview on `store`
  before merging [U].
- `formatConfigIssues` lines are printed as they are, as the SPEC and the frozen refusal test require. They come from
  config's formatter and are outside the command's own output rules [V: `src/config/load.ts`].
- Size: 17 criteria in two modules, done in 7 steps. Steps 1–2 (store) and 3–7 (command) can be done in separate
  sessions if the context runs short; the hand-off goes at a step boundary.

## Open questions
- SPEC-QUESTION from the tests phase (S13): store SPEC §Scenarios › Rules › Open lists migrations (step 4) before the
  key check (step 5). The frozen tests (S11, S13) need the key check of an existing store to come before
  migration 2. The plan runs the key check first; new stores still run migration 1 (which writes the key check)
  before it. The owner may want the SPEC's Open order changed to match (a SPEC edit, which no role in this phase
  may make).
- SPEC-QUESTION from the tests phase (C10): which record `acc-002` has is not stated. The test uses a `vanished`
  record without an entry; the plan needs no change for it.

## Check commands
- `pnpm check:fast` after each step; `pnpm test -- src/store` after steps 1–2; `pnpm test -- src/push-command` after
  steps 5–7; `pnpm check` before `/end-session`.
