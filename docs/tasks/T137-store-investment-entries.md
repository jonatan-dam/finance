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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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
