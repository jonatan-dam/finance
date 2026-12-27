---
id: T084
title: "Push command: push the stored records"
module: push-command
type: feature
risk: security
spec: src/push-command/SPEC.md#push-command
allow_deps: false
depends_on: []
paths: []
created: 2026-12-26
source: roadmap G3
---
## Goal
`pnpm finance:push`, with or without `--preview`, pushes the records that the import command has stored, and no longer needs a
synthetic records file. For each account that is mapped to Actual, the command reads the records with `storedRecords`
(`src/ingest/SPEC.md` § Stored records) from the store that it already opens, and gives them to `runPush`. The specs ask for this
in `src/ingest/SPEC.md` § Out of scope ("Follow-up task: Push command") and `src/push-command/SPEC.md` § Purpose and
§ Out of scope. It builds on T061 and T062 (push command), T067 (`storedRecords`) and T080 and T081 (import command), all merged.
This is the last task that roadmap goal G3 needs.

In scope for the spec phase:
- `src/push-command/SPEC.md`: where the records come from, the order of a command, what happens when the records of an account
  cannot be read, the output, messages, exit codes and allowed imports, and a step for stored records in § Check by hand. It says
  which of the criteria PC1 to PC11 and PE1 to PE9 are amended, so that the test-writer can update their tests.
- `src/push-command/CLAUDE.md`, and the lines in `src/ingest/SPEC.md`, `src/actual-sync/SPEC.md`, `src/import-command/SPEC.md` and
  `src/consent-command/SPEC.md` that call this work still to be done.

Not in this task:
- A change to the behaviour of `src/ingest`, `src/store` or `src/actual-sync`, or to the planning rules of a push.
- Fetching or importing in the push command, starting it after an import, and a schedule or service files.
- The balance check and matching transfers (roadmap G4), and alerts (G5).
- The check of `NODE_TLS_REJECT_UNAUTHORIZED` and `NODE_DEBUG` in the push command.

## Acceptance criteria (copied from the approved SPEC section)
From `src/push-command/SPEC.md` § Acceptance criteria, "Stored records (T084)". The example numbers and "C1", "F", "§" are those of
that SPEC. The other criteria of PC1 to PC11 and PE1 to PE9 still hold as written, with `--records` where they use a records file; only
PC1, PC2 and PE3 (with example E3) are amended. For PC10 only the input of one test changes, not the criterion. The store is a real one
in a temporary directory, filled through `store.imports.commit` with synthetic documents. Without `--records` unless stated.

The tests phase may change exactly these checks in approved tests and their helpers:

- PC1 (`push-command.exports.test.ts`): the list of allowed index files, and the titles that say "five".
- The usage text of PC2, PE3 and E3: the constant `USAGE` in `tests/helpers/push-command.ts`.
- PC2 (`push-command.arguments.test.ts`): the cases "no arguments" and "--preview without --records" are no longer refused. The
  test that arguments come before the config uses no arguments with an empty environment; it gets a refused argument instead.
- PC10 (`push-command.exit-codes.test.ts`): the test "when out and err throw on every line, a refusal still resolves with 1"
  uses no arguments as its refusal. That command now pushes an empty store and gives 0. The test gets a refused argument
  instead, for example `--records` without a path, and still expects 1.
- PE3 and E3 (`push-command.entry-start.test.ts`): the case without arguments gets `--records` as its only argument.
- The allowed forms of output lines (`OUT_FORMS` and `ERR_FORMS` in `tests/helpers/push-command.ts`) may get the two new lines.

- [ ] PS1 (amends PC1) The module imports only the six index files of §Imports and disk, and from `src/ingest` no value but
      `storedRecords`. `index.ts` exports the same names as before, and the type `PushCommandIo` is unchanged. `package.json`
      has no new dependency and the same script `finance:push`.
- [ ] PS2 (amends PC2) No arguments, and `--preview` alone, are accepted and use the stored records. Every other refused case of
      PC2 still gives 1, now with `usage: [--preview] [--records <absolute path>]`. A wrong argument is refused before the
      config is read.
- [ ] PS3 With pending, booked and vanished records stored for two mapped accounts, a push creates exactly one entry for each
      pending or booked record from the start date on, in the Actual account of its own account, with the record's id and its
      amount in øre unchanged. It gives 0 and saves the lists. The same command again makes no `create`, `update`, `remove` or
      `sync` call and gives 0. With `--preview` no write or `sync` call is made and nothing is saved.
- [ ] PS4 A mapped account without stored records gives `done` (or `planned`) with only zeros, and its saved list keeps its ids.
      With no stored records at all the command gives 0. Stored data that is not valid for an account that is not mapped
      changes nothing: the account is `unmapped`, and the command gives 0.
- [ ] PS5 With `--records F`, the stored records are not used: with other records stored for `acc-001` and a record that is not
      valid for `acc-002`, the calls, the output, the saved lists and the exit code are those of C1. Without `--records`, a
      records file that exists changes nothing.
- [ ] PS6 When one stored record among valid ones of `acc-001` is not valid, `err` has `finance push: acc-001: stored records not
      read: stored-invalid` once and before the first `call` line, and `out` has `acc-001: not pushed, records not read` in
      its place in config order. No client call names the Actual account of `acc-001`, and its saved list is unchanged.
      `acc-002` is pushed and saved, and the result is 2. The same holds with `--preview`, where nothing is saved, and for a
      record that the store cannot open (kind `storage`).
- [ ] PS7 When the records of every mapped account cannot be read, the result is 1, `createClient` is not called, `out` is empty,
      `err` has exactly one line per mapped account in config order, and no saved list changes.
- [ ] PS8 With `acc-001` left out: a run that stops at `open` gives `not done` for `acc-002`, still `not pushed, records not read`
      for `acc-001`, and 2; and when `stopped` has resolved before step 8 the result is 1 with `stopped by a signal before
      the run`. A failing `pushedLists.get` gives 1 with only its own message, also when stored records are not valid.
- [ ] PS9 With distinctive markers in the id, keys, description, `fields` and `rawRef` and a distinctive amount of stored records,
      valid and not valid, no line of `out` or `err` holds a marker, and every line has a form of §Output or §Messages. The
      import data of every account (state, revision, records, events, balances) is the same before and after each command.
- [ ] PS10 (amends PE3) `main.ts` started from another working directory: `--records` without a path gives 1 and the usage
      message (E3 as amended); no arguments with a config without a mapped account gives 0 and `no account is mapped to
      Actual` (E8); no arguments with a stored record and the refusing server gives 2 and the output of E5 (E9).
- [ ] PS11 The examples D1 to D10, E3 as amended, E8 and E9 pass as tests; every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** all 4 steps of the plan, without deviations. Commits `T084: summary line of a left-out account`, `T084: run without
  the left-out accounts` and `T084: push the stored records without a records file`.
- **From the tests phase:** commit `T084: hand-off tests`. The public API does not change, so there are no new stubs. Test
  files, all in `src/push-command/`:
  - `push-command.stored-examples.test.ts` (new): PS11, the examples D1 to D10.
  - `push-command.stored.test.ts` (new): PS3 to PS9; also what `runPush` gets, which accounts are read, and a `storedRecords`
    that rejects (kind `storage`).
  - `push-command.stored-properties.test.ts` (new): the invariants "Also with generated stored records".
  - `push-command.arguments.test.ts` (amended): PS2. Two cases left the list of refused ones; new tests for the accepted ones.
  - `push-command.exports.test.ts` (amended): PS1, six index files, and from `src/ingest` only the value `storedRecords`.
  - `push-command.entry-start.test.ts` (amended): PS10, E3 as amended and E8.
  - `push-command.entry-server.test.ts` (one test added): PS10, E9.
  - `push-command.exit-codes.test.ts` (amended): PC10, only the refused argument.
  - Helpers: `tests/helpers/push-stored.ts` (new); `tests/helpers/push-command.ts` (`USAGE` and the two new line forms).
- Proof: 156 tests in 8 files pass with the throwaway implementation. Shown to fail: 66 on the stubs, 47 on 16 deliberate faults, 0 by the type check only. Not checked (names that existed before): 43. Slow (over 1 s): none.
- **Not a test:** the `package.json` half of PS1 (the script, no new dependency), as for PC1 and PE1: no change in `src/` can make
  such a test fail. The reviewer checks that `package.json` is unchanged; B15 pins the dependencies.
- **Next step:** `pnpm check` outside the sandbox, then the code review and the security review.
- **Failing checks:** in the AI sandbox only: 9 tests of B11 and B14 in `pnpm test` (10439 others pass), and `pnpm format:check`,
  which cannot read a placeholder file that the sandbox makes (it reports nothing else). The parts of `pnpm check` were run
  separately, side by side; types, lint, tools tests, golden, fixtures, secrets and public check pass.
- **Files changed:** `src/push-command/arguments.ts`, `src/push-command/command.ts`, `src/push-command/output.ts`,
  `docs/STATUS.md`, this file. `package.json` is unchanged.

## Decisions and assumptions (with labels)
- Plan phase: the handling of a left-out account is built before the stored records become the source, so no step pushes an account
  that cannot be read with an empty list. [U]
- Plan phase: records from the store get no file positions; `record <n>` then falls back to the account's own index, which the
  code already does. [V] (read from `src/push-command/output.ts`)
- Tests phase: the generated record ids hold the account id, as real ones do, so no two accounts share a record id. [V] (`src/ingest`
  SPEC § Keys)
- Tests phase: "the import data is the same" is checked on the stored rows themselves, so a rewrite of equal data also fails. [U]
- Tests phase: when every mapped account is left out and `stopped` has also resolved, step 7 ends the command first; this case
  has no test. [U]
- One task: the change is one new source of records in a command that exists, and no part of it is of use alone. [U]
- The risk is security: the command reads financial data from the encrypted store and handles the store key and the API key.
  Amounts are passed on unchanged. [U]
- No new dependency, outside host, port, secret, config option or fact is needed. `IngestRecord` is assignable to `PushRecord`
  (`src/actual-sync/types.ts`), and the store is already opened with the configured key. [V] (read from the code)

Already fixed by approved specs, to keep:
- Stored records are read only through `storedRecords`. One invalid record gives `stored-invalid` for the whole account, and no
  record is skipped or repaired (`src/ingest/SPEC.md` § Stored records).
- Nothing is printed but the fixed forms: no record id, description, amount or date (`src/push-command/SPEC.md` § Output).
- All reads that can lead to a refusal come before the client is made, and exit code 1 means that no client was made (§ Exit
  codes). A `pushed` list is saved only for a `done` account, and never in a preview.

Decided in the spec phase (unattended, so each is the recommended answer):
- The proposed answers below are taken over as they are. [U]
- When the stored records of every mapped account cannot be read, the command gives 1 and makes no client, because there is
  nothing to push. This narrows the proposed exit code 2 to the case where another account can still be pushed. [U]
- A left-out account has two lines: one on stderr with the kind, at once, and `not pushed, records not read` in the summary. So
  the summary still has one line per configured account, and the kind is known even when the run ends with an exception. [U]
- A rejection of `storedRecords` counts as kind `storage`, as the command already does for the saved lists. [U]
- An `invalid` line is not expected for stored records: `storedRecords` already checks the account, the ids, the dates and the booking
  date that `planPush` checks. So there is no criterion for its position. [L] (read from the code of both modules)
- The app does not check that `--records` is used with a test store only; the SPEC states it as a requirement. [U]
- The two Node.js variables of T082 stay unchecked here: the library's process, which makes the connection, gets an empty
  environment. [V] (read from `src/actual-sync/library-process.ts`)
- 11 criteria, so the task is not split. [U]
- After round 1 of the spec gate: the list of approved checks that may change is complete for the uses of `args`, `USAGE`, the
  line forms and the import lists in the tests of `src/push-command`, their helpers and the boundary tests of other modules. The
  gate found the missing PC10 test. [V] (searched in the code)
- In the PC10 test only the refused argument changes: a refusal while `out` and `err` throw must still give 1. [U]
- H1 to H10 belong to the merge of T062, and H11 to H14 to first use; the SPEC now says so in both places. [U]

Proposed answers for the spec phase:
- Without `--records` the command pushes the stored records. `--records <path>` stays as an optional test input with its present
  rules, because the check by hand of T062 uses it. A command uses one source, never both. [U]
- The stored records are read after the store is opened, next to the saved `pushed` lists, for mapped accounts only. With no
  mapped account the command still reads no secret and opens no store. [U]
- When the stored records of one account cannot be read (`stored-invalid` or a store error), that account is left out of the
  run and gets a fixed line with the kind. The other accounts are pushed, and the exit code is 2. The account must not be pushed
  with an empty list, because it would then look `done`. [U]
- A mapped account without any stored record is not an error: nothing is created, and the import command reports why an account
  has no data. [U]
- `record <n>` in an `invalid` line is, for stored records, the position in the account's own list, from 0. [U]
- `src/push-command` may import `src/ingest/index.ts`, only for `storedRecords`. `src/actual-sync` still does not import ingest. [U]

## Before first use
For the user of the app, with a local test server, an invented budget, a test store and synthetic data only:
- The check by hand H1 to H10 of `src/push-command/SPEC.md` § Check by hand, if it is not done yet (table in the task file of T062).
- H11 to H14 of the same section, after H1 of the check by hand of the import command (T081), with the same test store. Results,
  only `ok` or a generic description:

| Step | Date | Result |
|---|---|---|
| H11 preview of the stored records | 2026-12-27 | ok |
| H12 push of the stored records | 2026-12-27 | ok |
| H13 the same push again | 2026-12-27 | ok |
| H14 the output holds no financial data | 2026-12-27 | ok |
