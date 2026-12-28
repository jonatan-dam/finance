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
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** § Loan balances of `src/store/SPEC.md` with its criteria (LB1 to LB9), invariants, examples (L1 to L9), out of scope and open questions; the older
  criteria and examples that name the schema version, there and in the SPECs of the check command and the backup command; one rule in
  `src/store/CLAUDE.md`. Commit: `T128: hand-off spec`.
- **Next step:** the spec gate, then the tests phase. It starts from the list of approved files under "Loan balances (T128)" in § Acceptance criteria.
- **Failing checks:** none (`pnpm public:check` passes; no code changed, so no test was run).
- **Files changed:** `src/store/SPEC.md`, `src/store/CLAUDE.md`, `src/check-command/SPEC.md`, `src/backup-command/SPEC.md`, `docs/STATUS.md`, this file.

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
