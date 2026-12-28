---
id: T128
title: "Store: keep the entered loan balances"
module: store
type: feature
risk: security
spec: src/store/SPEC.md#loan-balances
allow_deps: false
depends_on: [T127]
paths: []
created: 2026-12-28
source: roadmap G8
---
## Goal
An open store keeps the balances that the user of the app enters for each loan: a caller can add an entry and read all entries of one loan in a fixed order.
`src/store/SPEC.md` gets a new section § Loan balances for it, with the next migration. The purpose of the module already names loan entries, and its § Out of scope left
the table to a later task. The rules follow § Encryption and § Import data (ADR 0011), and the form of an entry comes from
`src/loans/SPEC.md` § Monthly balances (T127). Roadmap G8 needs it before a command can save a balance.

Not in this task:
- The form of an entry, which one counts and the comparison with the forecast: that is `src/loans`. The store may not import it, so a document is opaque here.
- A call that deletes, replaces or repairs an entry, and removing the entries of a loan that is no longer in the config.
- The command that enters a balance, and any config field.
- Detected loan payments and the figures of the pre-filled tax return.
- Any change to the tables, documents and calls that exist, or to the format of a backup.

## Acceptance criteria (copied from the approved SPEC section)
From `src/store/SPEC.md` § Acceptance criteria, Loan balances (T128), which has the full text and the list of the approved test files and helpers that
change. The schema version becomes 6, which amends S9, S12, PL2, IM2, CO2, SA2, BU8, RS4, Scenarios examples 1 and 13, U12 and RE16 there, the lists of fields
in the tests of BU1 and RS1, CK6 of `src/check-command/SPEC.md`, and BC7, BR7 and E10 of `src/backup-command/SPEC.md`. The implementer changes no test.

- [ ] LB1 The type `LoanBalanceRepository` is exported, an open store has `loanBalances` with exactly `list` and `add`, and the repositories leave each
      other's rows alone.
- [ ] LB2 Migration 6: a new store has version 6 and the table of the SPEC; stores of version 1 to 5 are migrated with no earlier row changed; version 7 is too
      new; a table in the way gives `open-failed` at version 5; another key changes nothing.
- [ ] LB3 `list` and `add` behave as in the examples, also after a reopen: the order added, each loan on its own, any JSON value, no shared objects.
- [ ] LB4 Two open stores, and two processes with 20 entries each, lose no entry. The highest number and a held write lock give `storage` and change no row.
- [ ] LB5 No marker, day, amount or key byte in a file of the store directory; the stored form is that of the SPEC; equal documents give different blobs.
- [ ] LB6 An entry that was changed, moved, sealed for another purpose, is no JSON or is missing before the last one gives `storage` from `list`; another loan is
      still `ok`, and `add` changes no row that was there.
- [ ] LB7 `RangeError` for a wrong loan id first, `TypeError` for a document that cannot be written, no value in a message, `storage` after `close()`, no
      `console`.
- [ ] LB8 A backup that is restored has the entries of both loans and takes new ones; a store of version 5 is copied and restored as it is.
- [ ] LB9 The examples L1 to L9 pass; every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done: all 5 steps of `docs/tasks/T128-plan.md`, without a deviation.
- **Done:** `T128: subkey and associated data of loan balances`, `T128: check of the loan id`, `T128: repository of loan balances` and
  `T128: migration 6 and loanBalances in an open store`. The stub in `index.ts` is gone. No test, helper, fixture, SPEC or `package.json` was changed.
- From the tests phase, for the later gates: the interface stubs, the tests of LB1 to LB9 and of the invariants, and the amended approved tests. Commits:
  `T128: hand-off tests` (two).
- Proof: 405 tests in 22 files pass with the throwaway implementation. Shown to fail: 254 on the stubs, 24 on 17 deliberate faults, 1 by the type check only.
  Not checked (names that existed before): 126. Slow (over 1 s): none.
  - `src/store/loan-balances.open.test.ts`: LB1 (exports, required field, the repositories leave each other's rows alone) and LB2 (migration 6, stores of
    version 1 to 5, a version that is too new, a table in the way, another key).
  - `src/store/loan-balances.test.ts`: LB3 (order, each loan on its own, any JSON value, copies), LB4 (two stores, two processes, the highest number, a write
    lock) and LB9 (L1 to L9, on one open store and with a reopen before every call).
  - `src/store/loan-balances.encryption.test.ts`: LB5 (no plain text, the stored form, different blobs) and LB6 (entries that cannot be read or are missing).
  - `src/store/loan-balances.arguments.test.ts`: LB7 (both arguments, their order, after `close()`). Every test file spies on `console`.
  - `src/store/loan-balances.backup.test.ts`: LB8 (entries of two loans, and a store of version 5).
  - `src/store/loan-balances.properties.test.ts`: the three invariants of § Invariants, Loan balances.
  - Helpers: `tests/helpers/loan-balances.ts`, and `loan-balances-child.ts` for the tests with another process.
- **Approved tests amended by LB2:** the files that the SPEC lists under "Loan balances (T128)", only for the versions (6, too new is 7), the tables, the fields
  and the entry that fills the new table.
- **Next step:** the code review and the security review, then the merge gate.
- **Failing checks:** every part of `pnpm check` was run on its own, not as the one command. `pnpm test`: 13490 of 13499 pass; the 9 that fail are B11 and B14 of
  `src/actual-sync` (`create-client.offline-budget.test.ts`, `create-client.download.test.ts`), which the plan expects to fail in the AI sandbox only. That module
  does not import the store. They were not run outside the sandbox here, so `pnpm check` must be run there before the merge. All other parts pass: typecheck,
  lint, `format:check` (it only reports that it may not read an empty placeholder file of the sandbox), `test:tools`, golden, fixtures, secrets and
  `public:check`. The three modules of the plan pass: `src/store` 1243, `src/check-command` 654, `src/backup-command` 455.
- **Files changed:** in the implement phase `args.ts`, `calls.ts`, `index.ts`, `loan-balances.ts` (new), `open.ts`, `schema.ts`, `seal.ts` and `types.ts` in
  `src/store`, `docs/STATUS.md` and this file. In the plan phase `docs/tasks/T128-plan.md`. In the tests phase `index.ts`, `types.ts`, the six `loan-balances.*test.ts` files and the amended tests in `src/store`; `run.results.test.ts` in
  `src/check-command`; `run.errors.test.ts`, `run.examples.test.ts` and `run.properties.test.ts` in `src/backup-command`; in `tests/helpers`
  `loan-balances.ts`, `loan-balances-child.ts`, `import-data.ts`, `store-backup.ts`, `backup-command.ts`, `backup-entry.ts` and `restore-command.ts`;
  `docs/STATUS.md` and this file.

## Decisions and assumptions (with labels)
- Amounts are sealed. Which columns are plain text is decided in the spec phase by the rule of ADR 0011: only what a query needs, and nothing with financial
  detail. A loan's id from the config may be plain text, like the id of an account. [U]
- Each entry gets its own subkey purpose and associated data that binds it to its place, so that a sealed entry moved to another row or loan does not
  open. [U]
- An entry that cannot be opened is an error for the whole call and is never skipped, as in § Import data. [U]
- Two callers that add an entry at the same time never lose one: the spec phase chooses between a revision and a number given by the store. [U]
- The migration only adds a table. A store of an earlier version is migrated when it is opened, and what it holds stays as it is. [U]
- A backup copies the whole store, so it holds the new table without a change to `writeStoreBackup`. A test shows that a restored store still has the
  entries. [U]
- Approved tests that name the newest schema version have to follow the new one. The tests phase changes only those lines and names them. [U]

Decided in the spec phase (unattended, so each is the recommended option):
- The repository is `loanBalances`, a required field of `Store`, with only `list` and `add`. `list` returns the bare documents, which is what
  `readLoanBalances` takes. [U]
- The store gives each entry the next number of its loan, under the write lock. A revision would make a caller read and try again, and an entry never depends
  on the ones before it. [U]
- Plain text are only the loan id and the number. The day stays sealed, unlike that of an account balance, because no query needs it. [U]
- `list` also gives `storage` when a number is missing before the last one: a lost correction would let a wrong balance count. A missing last entry
  cannot be noticed, and that is accepted as for the other tables. [U]
- `add` opens no stored entry, so it also works when `list` fails. It replaces nothing, so nothing is lost, unlike `save` of the sent alerts. [U]
- The length of a sealed entry shows about how many digits the amount has. Accepted without padding, as ADR 0011 does for sizes. [U]
- The SQL of migration 6 behaves as the SPEC says. [V] (tried in memory with Node 26.13.1, 2026-12-28)
- The backup, restore and backup-command tests name versions 5 and 6 as well, which was not so in T109. The SPEC lists every file that changes. [V] (searched in
  `src` and `tests`)
- `fillStore` and `readEverything` in `tests/helpers/store-backup.ts` get loan entries, so that "data in every repository" stays true. [U]
- The fixed output of the restore command does not name loan balances. That is another module, so it is a follow-up task, needed before the command that
  enters balances is used: Backup command: name the loan balances after a restore. [U]
- 9 acceptance criteria, so no split. No config option, no public fact and no ADR: ADR 0011 covers sealed values with plain ids and numbers. [U]

Decided in the tests phase (unattended):
- The stub adds `loanBalances` in `index.ts`, around `openStore`, because this phase may not change `open.ts`. The implementation moves the field to
  `types.ts` and `open.ts` and removes the stub, as in T109. [U]
- "The message names `loanId` or `document`" is tested as: it has that word, and not the other one. [U]
- `list` still reads while another connection holds a write lock, because the SPEC makes it a plain read. [U]
- That `add` reads the highest number under the write lock is tested with another process that holds the lock, inserts an entry and then commits. [U]
