---
id: T137
title: "Store: keep the investment entries"
module: store
type: feature
risk: security
spec: src/store/SPEC.md#investment-entries
allow_deps: false
depends_on: [T136]
paths: []
created: 2026-12-28
source: roadmap G12
---
## Goal
An open store keeps the entries that the user of the app makes about funds: a caller can add one or more entries in one step, and read all of them in the order in which they were added.
`src/store/SPEC.md` gets a new section § Investment entries for it, with the next migration. The rules follow § Encryption and § Loan balances (ADR 0011), and the form of an entry comes from
`src/investments/SPEC.md` § Entries (T136). Roadmap G12 needs it before a page can save a holding, a purchase, a sale or a value.

In scope:
- The repository with its calls, the table, what is plain text, the subkey and associated data, the arguments that are refused, and the errors.
- Adding several entries at once, for a file: all of them are stored or none.
- The entries after a backup and a restore, and stores of every earlier version.

Not in this task:
- The form of an entry, which one counts, and every amount that is computed: that is `src/investments`. The store may not import it, so a document is opaque here.
- A call that deletes, replaces or repairs an entry.
- Reading a file with entries, the page that saves them, and any config field.
- The output of the restore command. If its fixed text must name these entries, that gets a `Follow-up task:` line, as for the loan balances.
- Any change to the tables, documents and calls that exist, or to the format of a backup.

## Acceptance criteria (copied from the approved SPEC section)
From `src/store/SPEC.md` § Acceptance criteria, Investment entries (T137), which has the full text and the list of the approved test files and helpers that
change. The schema version becomes 7, which amends S9, S12, PL2, IM2, CO2, SA2, LB2, LB8, BU8, RS4, Scenarios examples 1 and 13, U12 and RE16 there, the lists of
fields in the tests of BU1 and RS1, CK6 of `src/check-command/SPEC.md`, and BC7, BR7 and E10 of `src/backup-command/SPEC.md`. The implementer changes no test.

- [ ] IS1 The type `InvestmentEntryRepository` is exported, an open store has `investmentEntries` with exactly `list` and `add`, and the repositories leave
      each other's rows alone.
- [ ] IS2 Migration 7: a new store has version 7 and the table of the SPEC; stores of version 1 to 6 are migrated with no earlier row changed; version 8 is too
      new; a table in the way gives `open-failed` at version 6; another key changes nothing.
- [ ] IS3 `list` and `add` behave as in the examples, also after a reopen: the order given over several calls, 2 000 documents in one call, any JSON value, no
      shared objects.
- [ ] IS4 All or none: a refused row, too few numbers left or a held write lock gives `storage` and changes no row; the same call works when the cause is gone.
- [ ] IS5 Two open stores, and two processes with 10 calls of 3 entries each, lose no entry, and the entries of a call stay together. `list` never shows rows
      that are not committed.
- [ ] IS6 No marker, name, id, day, amount or key byte in a file of the store directory; the stored form is that of the SPEC; equal documents give different blobs.
- [ ] IS7 An entry that was changed, moved, sealed for another purpose, is no JSON or is missing before the last one gives `storage` from `list`; `add` still
      works and changes no row that was there.
- [ ] IS8 A backup that is restored has the entries and takes new ones; a store of version 6 is copied and restored as it is.
- [ ] IS9 `TypeError` for anything but an array of documents that can be written, no value in a message, `storage` after `close()`, no `console`.
- [ ] IS10 The examples J1 to J10 pass; every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** all 5 steps of the plan. Commit: `T137: keep the investment entries in the store (migration 7, repository, subkey)`. No test, helper, fixture, SPEC or `package.json`
  changed in this phase. Before it, the tests phase (`T137: hand-off tests`) wrote these tests:
  - `src/store/investment-entries.open.test.ts`: IS1 and IS2.
  - `src/store/investment-entries.test.ts`: IS3, IS4, IS5, and IS10 with the examples J1 to J10.
  - `src/store/investment-entries.encryption.test.ts`: IS6 and IS7.
  - `src/store/investment-entries.backup.test.ts`: IS8.
  - `src/store/investment-entries.arguments.test.ts`: IS9.
  - `src/store/investment-entries.properties.test.ts`: the three invariants of T137.
  - `tests/helpers/investment-entries.ts` and `investment-entries-child.ts`: helpers, and the second process of IS5.
  - The approved tests and helpers that the SPEC lists under Investment entries (T137): only the versions (7 and 8), the lists of tables and fields, and the entries that fill the
    new table. Titles that name a version or the amending task follow.
  - Repair after round 1 of the tests gate: `src/store/loan-balances.open.test.ts` (LB2) now also checks that a store that a table in the way stops at version 5 has no table
    `investment_entries`. No other test changed.
- Proof (of all changed test files, against the merge base with main): 424 tests in 24 files pass with the throwaway implementation. Shown to fail: 264 on the stubs, 30 on 24 deliberate faults, 1 by the type check only.
  Not checked (names that existed before): 129. Slow (over 1 s): none.
- Proof (of this round, only the file that changed after `T137: hand-off tests`): 16 tests in 1 files pass with the throwaway implementation. Shown to fail: 8 on the stubs, 5 on 6
  deliberate faults, 0 by the type check only. Not checked (names that existed before): 3. Slow (over 1 s): none.
- **Next step:** the code review and the security review of the branch.
- **Failing checks:** in the AI sandbox, `pnpm test` has 9 failures of 13588 tests: B11 and B14 of `src/actual-sync` (`create-client.offline-budget.test.ts`,
  `create-client.download.test.ts`). The plan expects them there; that module does not use the store. The cause was not examined again in this phase [L], so the runner's own
  `pnpm check` outside the sandbox has to confirm it. The parts of `pnpm check` were run one by one, the test suite in two shards; every other part passes. `format:check` passes and
  only reports a placeholder file of the sandbox that it cannot read. All tests of `src/store`, `src/check-command` and `src/backup-command` pass.
- **Files changed:** `src/store/seal.ts`, `args.ts`, `calls.ts`, `investment-entries.ts` (new), `schema.ts`, `open.ts`, `types.ts` and `index.ts`, all in `src/store`;
  `docs/STATUS.md`, this file.

Follow-up task: Backup command: name the investment entries after a restore

## Decisions and assumptions (with labels)
- Names of funds, days and amounts are sealed. Plain text is only what a query needs, and nothing with financial detail (ADR 0011). [U]
- Recommended: one series of entries for all funds, with a number that the store gives under the write lock. The overview always needs every fund, and the file then does not show how many funds there
  are. [U]
- An entry that is missing before the last one or cannot be opened is an error for the whole call and is never skipped, as in § Loan balances: it could be the one that counts. [U]
- Two callers that add at the same time never lose an entry, and the entries of one call stay together in the order given. [U]
- The migration only adds a table, and takes the next free number at the time of the spec phase. The newest version is 6 today. [V] (read in `src/store/SPEC.md` § Loan balances)
- A backup copies the whole store, so it holds the new table without a change to `writeStoreBackup`. A test shows that a restored store still has the entries. [U]
- Approved tests that name the newest schema version have to follow the new one, also those of the check and backup commands, as in T128. The SPEC lists them, and the tests phase changes only those lines. [U]
- The risk is security: the task adds sealed private data to the store. [U]

Decided in the implement phase:
- Steps 1 to 4 of the plan are one commit, not one for each step: the version, the migration and the wiring only work together. No other deviation from the plan. [U]

Decided in the plan phase:
- The check of the array is a new function `serialiseDocuments` in `args.ts`, on top of `serialiseDocument`. It goes over the array in a way that also visits a hole. [U]
- An empty array takes the same path as any other call, with the write lock, and has no early return. [U]

Decided in the tests phase:
- The stub adds `investmentEntries` in `index.ts`, around `openStore`, because this phase may not change `open.ts`. The implementation moves the field to `types.ts` and
  `open.ts` and removes the stub, as in T128. [U]
- "No error carries a count or a position" is tested as: the `TypeError` message of `add` holds no digit. [U]

Decided in the spec phase (unattended, so each is the recommended option):
- The repository is `investmentEntries`, a required field of `Store`, with only `list` and `add`. `list` returns the bare documents, which is what `readInvestments` takes. [U]
- `add` takes an array, also for one entry, so there is one way to add and the order in a call is always clear. [U]
- An empty array is allowed and adds nothing: a file can hold only entries that are stored already. It still gives `storage` when the store is closed or locked. [U]
- Every wrong argument of `add` is a `TypeError` that names `documents`. The message gives no position in the array. [U]
- No revision: `src/investments/SPEC.md` § Invariants says that a checked document is still accepted when other accepted ones were added in between. [V] (read there)
- Plain text is only the number. The kind stays sealed too, because no query needs it. The length of a sealed entry still lets a reader of the file guess its kind; accepted without
  padding, as ADR 0011 does for sizes. [U]
- No limit on the number or the size of the documents. The limits of a file belong to the SPEC of the file. [U]
- The SQL of migration 7, and the rollback after a trigger has refused a row, behave as the SPEC says. [V] (tried with Node 26.13.1 and a synthetic temporary database, 2026-12-28)
- The files that name the newest version, the tables or the fields are those that T128 changed, and two tests that T128 added. [V] (searched in `src` and `tests`)
- `src/backup-command/SPEC.md` and `src/check-command/SPEC.md` get only the new versions, the new row of CK6 and the mention of the follow-up, as in T128. [U]
- The line in the output of the restore command is a follow-up task: Backup command: name the investment entries after a restore. One task can do it together with that of the loan
  balances. It is needed before the page that enters the entries is used. [U]
- 10 acceptance criteria, so no split. No config option, no public fact and no ADR: ADR 0011 and ADR 0023 cover it. [U]
