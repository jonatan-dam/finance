---
id: T061
title: "Actual sync: store the pushed list and wire the push run behind a command function"
module: push-command
type: feature
risk: security
spec: src/push-command/SPEC.md#push-command
allow_deps: false
paths: []
created: 2026-12-21
---
## Goal
Store the `pushed` list per push target (one `accountId` with one `actualAccountId`, §Push › Repeated and
interrupted pushes), saving it only after a `done` account, and connect fetch, store and push into one run that
resolves the secrets from the config fields added in T060. Add a push command that starts Node.js with
`--disable-sigusr1` (ADR 0017), calls `close` and exits when it gets SIGINT, SIGTERM or SIGHUP, and keeps
inherited open file descriptors away from the library process. The spec phase writes a new section
`§Push command` in `src/actual-sync/SPEC.md` (and the store part in `src/store/SPEC.md` if it belongs there) and
stops at the spec gate. The task ends with the check by hand against a local test Actual server with synthetic
data, before first use (§Library calls).

Narrowed in the spec phase (see Decisions): T061 is the store part (`src/store/SPEC.md` §Pushed lists) and the
composition root `runPushCommand` in a new module `src/push-command` (`src/push-command/SPEC.md` §Push command), with
records from a synthetic file. The entry file, signal wiring, `--disable-sigusr1`, inherited descriptors, the two T056
points and the check by hand move to a follow-up task.

Not in this task:
- The schedule of runs and a preview command, unless the spec phase finds them needed for the push command.
- Sending `kept`, deletes, account issues, a stopped run or a `closeError` anywhere (alerts).
- Comparing balances and matching transfers (reconcile).

## Acceptance criteria (copied from the approved SPEC section)

From `src/store/SPEC.md` § Acceptance criteria, Pushed lists (T061). T061 amends S1, S9 and S12 and the Scenarios
examples 1 and 13, because the schema version is now 2. The test-writer of T061 updates the tests of those criteria,
and every test that sets a version above the supported one uses 3. The implementer changes no test.

- [ ] PL1 `src/store/index.ts` also exports the type `PushedListRepository`, and an open store has `pushedLists`. S1
      to S3 still hold with this addition.
- [ ] PL2 A new store has `user_version` 2 and exactly the tables `store_meta`, `scenarios` and `pushed_lists`
      (amends S9 and example 1). A version-1 store made by the test with the SQL of migration 1, its key check and one
      scenario opens with `ok`, then has `user_version` 2 and the table `pushed_lists`, and the scenario reads back
      unchanged. A database with `user_version` 3 gives `{ kind: "schema-too-new", found: 3, supported: 2 }`, and its
      file bytes are unchanged (amends S12 and example 13). A version-1 store that already holds a table
      `pushed_lists` gives `open-failed`, and its `user_version` stays 1.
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

From `src/push-command/SPEC.md` § Acceptance criteria, Push command (T061). Tests use temporary directories for the
config, the secrets, the store and the records file, synthetic values only, and the in-memory fake `ActualClient` of
`src/actual-sync`'s Connection tests, made through `createClient`. No test uses a real server, the real library, the
instance config or a real key.

- [ ] PC1 `src/push-command/index.ts` exports exactly `runPushCommand` and the type `PushCommandIo`. The module imports
      only the five index files in §Imports and disk, no `node:` built-in and no package. `package.json` has no new
      dependency and no new script, and the module has no entry file.
- [ ] PC2 Each case of §Arguments that is refused gives 1 with the usage message, and a relative records path or one
      with a `..` segment gives 1 with its message. `--preview --records F` and `--records F --preview` are accepted.
      In each refused case `createClient` is not called, and no message holds a distinctive marker from the arguments.
- [ ] PC3 Each rule of §Records file gives 1 with its message: a missing file, a symbolic link, a file of
      `MAX_RECORDS_FILE_BYTES` + 1 bytes, `{`, a top-level list, an extra top-level key, `_synthetic` false or `"true"`,
      a record without `description` or with an extra key, an `amount` of 0.5, a `status` of `"settled"`, an empty
      `id`, and a record whose `accountId` is not configured. A file of exactly `MAX_RECORDS_FILE_BYTES` with a valid
      form is accepted. A record with the date `2026-02-30`, and two records with the same id, are accepted here and
      give `invalid` for their account.
- [ ] PC4 With no mapped account the command prints `no account is mapped to Actual` and gives 0, also when
      `FINANCE_SECRETS_DIR` is unset; `createClient` is not called and no store file is created. A config error, each
      missing secret, a wrong store key and a failing `pushedLists.get` each give 1 with the message of §Messages, and
      `createClient` is not called.
- [ ] PC5 `createClient` gets exactly the options of §Order of a command, with and without
      `encryption_password_ref`. `runPush` gets every configured account in config order, each with its records in
      file order and its saved list (`[]` without `actual`), mode `"push"` or `"preview"` as in the arguments, and
      `maxDeletes` from the config.
- [ ] PC6 In mode push, each `done` account's `pushed` is saved under its configured Actual account id, and the lists
      of every other account are unchanged. In mode preview nothing is saved and the fake gets no write or `sync`
      call. A list saved for another Actual account id reads as `[]` and is replaced after a `done` run (C9). A second
      command with the same file after C1 makes no `create`, `update`, `remove` or `sync` call and gives 0.
- [ ] PC7 When `stopped` resolves during a client call, `close` is called before that call answers. Accounts that
      were `done` before are saved, `stopped by a signal` is printed, and the result is 2 (C5). When `stopped` has
      resolved before step 8, the result is 1, and `createClient` is not called.
- [ ] PC8 Every line of `out` and `err` matches one of the forms of §Output and §Messages: the summary in config order
      with kept counts per reason and file positions for `invalid`, and one `call` line per client call, `close`
      included. With distinctive markers in record ids, descriptions, amounts, the Actual account ids, the budget id,
      the API key, the password, the server address and every path, no line holds a marker.
- [ ] PC9 The exit code follows §Exit codes for each of: all `done`; all `planned`; a stop at `sync`; a `closeError`;
      `invalid`; `too-many-deletes`; an issue `not-found` and one `closed`, each alone; an issue `unmapped` beside a
      `done` account (0); a failed save; a signal.
- [ ] PC10 `runPushCommand` never rejects: when `createClient` throws, the result is 1; when a fake client call throws
      or `out` and `err` throw on every line, the command still resolves with 0, 1 or 2. Whenever `open` was called,
      `close` was called before the promise resolved.
- [ ] PC11 Every Push command example below passes as a test, and every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- Resolved at the tests gate (2026-12-21: SR1 test and `src/secret-refs/SPEC.md` text now allow
  `src/push-command/command.ts`). Former dispute: src/secret-refs/secret-refs.boundaries.test.ts > SR1 who uses src/secret-refs > among the non-test
  files in src, only src/planner-web/run.ts imports it: the test (and the SR1 text in `src/secret-refs/SPEC.md`) was
  not amended for T061. `src/push-command/SPEC.md` § Imports and disk says the module imports `src/secret-refs`, the
  task's Decisions put the composition root in `src/push-command` because only entry points may import secret-refs,
  and `src/secret-refs/CLAUDE.md` already lists `src/push-command` as an allowed importer. The expected list should be
  `["src/planner-web/run.ts", "src/push-command/command.ts"]` (or allow any file under `src/push-command/`).
  Full `pnpm check` on the implementation: SR1 is the only real failure. B11 and B14 fail inside the AI sandbox only
  (known, see STATUS). Types, lint, format, test:tools (207), golden (11), fixtures, secrets scan and public check pass.
- **Phase and state:** implement phase, blocked by the TEST-DISPUTE above (back to the tests gate). Plan steps 1–6
  are done and committed; step 7 (full `pnpm check`) ran and fails only on SR1 (plus B11/B14, sandbox only).
- **Done:** "T061: store schema version 2 with migration 2 after the key check", "T061: pushed list repository in the
  store", "T061: push command composition root runPushCommand". This session: full `pnpm check` and the dispute.
- **Next step:** the tests gate amends SR1 (test and `src/secret-refs/SPEC.md` text) to allow `src/push-command`; then
  a fresh implement session reruns `pnpm check` and ends with `/end-session`. No code change is expected.
- **Failing checks:** `pnpm check` > SR1 in `src/secret-refs/secret-refs.boundaries.test.ts` (disputed); B11, B14
  fail inside the AI sandbox only.
- **Files changed (implement phase):** src/store/{schema,seal,open,calls,pushed-lists,scenarios,types}.ts,
  src/push-command/{limits,arguments,records,output,command,index}.ts, docs/tasks/T061-actual-sync-push-command.md,
  docs/STATUS.md. Two deviations from the plan are in Decisions.
- Earlier phases: plan, done. The plan is `docs/tasks/T061-plan.md` (7 steps). Tests phase: done (proven).
- Plan notes: the key check runs before migration 2, so the frozen S11 and S13 tests hold (see the SPEC-QUESTION on
  S13). `runMigration1` must write version 1, not the supported version. The stop listener is registered once at the
  start; a client guard records `open` and `close` so that close always follows open.
- Proof: 280 tests in 13 files pass with the throwaway implementation. Shown to fail: 230 on the stubs, 8 on 8
  deliberate faults, 2 by the type check only. Not checked (names that existed before): 40.
- **Test files:**
  - `src/store/pushed-lists.test.ts`: PL1 (type and `pushedLists`), PL2 (version 2, migration of a version-1 store made
    by the test, version 3 refused, an existing `pushed_lists` table gives `open-failed`), PL3, PL4, PL5, PL6 (P1–P9).
  - `src/store/pushed-lists.properties.test.ts`: the three Pushed lists invariants (model test with reopening,
    rejected calls change no row, blob privacy and binding to key and account id).
  - `src/store/scenarios.open.test.ts`, `src/store/scenarios.repository.test.ts`: S9, S12 and examples 1 and 13 as
    amended (version 2; version 3 for "too new").
  - `src/push-command/push-command.examples.test.ts`: PC11 (C1–C11).
  - `src/push-command/push-command.arguments.test.ts`: PC2. `push-command.records.test.ts`: PC3.
    `push-command.refusals.test.ts`: PC4. `push-command.wiring.test.ts`: PC5, PC6 (spy on `runPush`).
    `push-command.exit-codes.test.ts`: PC7, PC9, PC10. `push-command.output.test.ts`: PC8.
    `push-command.exports.test.ts`: PC1 (exports, types, imports). `push-command.properties.test.ts`: the seven
    Push command invariants.
  - Helpers: `tests/helpers/pushed-lists.ts`, `tests/helpers/push-command.ts`; fixture
    `fixtures/push-command/records-f.json` (F).
- **Stubs:** `src/push-command/index.ts`, `src/push-command/types.ts`; `src/store/types.ts` and `index.ts` export
  `PushedListRepository`. `Store.pushedLists` is optional in the stub only, so the existing `openStore` still type
  checks; the implementer makes it required.
- PC1, package.json half: no test, because no fault in `src/` can break one. The dependencies stay pinned by B15; "no
  new script" is left to the review.
- SPEC-QUESTION: S13 (unchanged) says a version-1 store without the key-check row is not changed by `openStore`, and
  S11 says a wrong key leaves the file unchanged. § Scenarios › Open runs migrations (step 4) before the key check
  (step 5), which would write migration 2 first. Should the key check come before migration 2 (or the migration be
  rolled back when the key check fails)? The tests keep S13 as it is. The plan runs the key check first; a SPEC
  edit to the Open order would make the text match.
- SPEC-QUESTION: C10 does not say which record `acc-002` has. The calls (`entries` twice) need a record that gives no
  operation; the test uses a `vanished` record without an entry.
- **Done:** tests phase: commits "T061: hand-off tests". Plan phase: commit "T061: hand-off plan".
- **Failing checks:** none on the committed tree; the new tests fail on the stubs as intended.
- **Files changed (plan phase):** docs/tasks/T061-plan.md, docs/tasks/T061-actual-sync-push-command.md, docs/STATUS.md
- **Files changed (tests phase):** src/store/types.ts, src/store/index.ts, src/store/pushed-lists.test.ts,
  src/store/pushed-lists.properties.test.ts, src/store/scenarios.open.test.ts, src/store/scenarios.repository.test.ts,
  src/push-command/index.ts, src/push-command/types.ts, src/push-command/push-command.*.test.ts (9 files),
  tests/helpers/pushed-lists.ts, tests/helpers/push-command.ts, fixtures/push-command/records-f.json

## Decisions and assumptions (with labels)
- Type feature with a spec phase first, risk security, and the check by hand stays in this task: decided by the
  owner when the task was created (2026-12-21). Changed in the spec phase: the check by hand moves to the follow-up
  task below (owner, 2026-12-21).
- Split in two, each tested and merged on its own [U: decision, owner, spec phase]. T061: the store part and the
  composition root `runPushCommand`. Follow-up task: "Actual sync: push command entry with signal handling and the
  check by hand" (entry file and script with `--disable-sigusr1` and its SIGUSR1 test, signals turned into `stopped`,
  `createActualClient` passed in, the install requirement on inherited descriptors, tests for the two T056 points,
  and the check by hand). T061 still has 17 criteria (PL1–PL6, PC1–PC11), because the store migration, the wiring
  and the output each need their own checks. Splitting further would leave a store part that nothing uses.
- Records come through the command from a file that must carry `"_synthetic": true`, because nothing stores records
  yet (the store has no records table, and ingest's storing and the fetch are not specified). Fetch is not part of
  T061. The ingest task that stores records plugs into the same place [U: decision, owner].
- The composition root lives in a new module `src/push-command`, because only entry points may import `secret-refs`
  (ADR 0012). actual-sync's import rules stay unchanged [U: decision, owner].
- The `pushed` list lives in the store (the only module that writes to disk), encrypted like scenarios, because it
  holds record ids. One row per configured account. A list saved for another Actual account reads as `[]` and is
  replaced on the next save [U: decision, owner]. Migration 2 makes the schema version 2. This amends S1, S9, S12 and
  the Scenarios examples 1 and 13, so the tests phase updates those tests.
- `store` is on the ultrareview list (`.claude/roles.json`). The runner does not remind about it, because this task's
  module is `push-command`, so the owner runs it before merging [U].
- Preview is a flag of the same command (`--preview`) [U: decision, owner].
- Exit codes 0 / 1 / 2 (§Exit codes) [U: decision, owner].
- The output holds counts, kinds and reasons only, never balances or record data [U: decision, owner].
- A records file with a record for an unconfigured account is refused (1). Accounts that are `done` are saved after a
  stop signal. No mapped account gives 0 [U: decision, owner].
- Inherited open file descriptors are not closed by the app. Starting the command without them becomes an install
  requirement, written down and checked by hand in the follow-up [U: decision, owner]. Node.js cannot tell them from
  its own descriptors [L].
- The T057 points without a test are covered by B16 of T058 (blob addresses, `"opaqueredirect"`, a call before
  `open`) [V: `src/actual-sync/SPEC.md` B16]. The two T056 points go to the follow-up [U: decision].
- Fact `actual.api.budget_list` is [L] (checked 2026-12-21), not [?] as noted when the task was created. The
  follow-up's check by hand runs it; T061 does not depend on it [V: `data/facts.json`].
- No new public fact is needed for T061.
- Plan phase: the key check of an existing store runs before migration 2, as the frozen S11 and S13 tests require
  [V: `src/store/scenarios.open.test.ts`]; the SPEC's Open order is the open SPEC-QUESTION.
- Plan phase: the command's own close on a signal is logged as a `call close` line and skipped when close was already
  called; its failure is only logged, and `closeError` comes from `runPush` [U: decision].
- Implement phase, deviation from plan step 2: `Store.pushedLists` stays optional in the type (`openStore` always sets
  it). Made required, the approved tests `src/store/pushed-lists.test.ts` (PL1, `?.`) and
  `tests/helpers/pushed-lists.ts` (`=== undefined`) fail the lint rule on unnecessary conditions. The SPEC shows it as
  required; the push command treats a missing `pushedLists` as a `storage` error [U: decision].
- Implement phase, deviation from plan step 6: no client guard. The approved wiring test (PC5) requires `runPush` to
  get the exact client from `createClient`. The command learns of a close from `runPush`'s `log` (step `close`). On a
  signal it closes once unless a close was seen. If `runPush` throws, it calls close unless one was seen (close is safe
  without open) [U: decision].
- Plan phase: store constants of the command are 1 000 ms busy timeout and 262 144 scenario bytes, the same as
  planner-web (technical constants, not rates or limits) [U: decision].
