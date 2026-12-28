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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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
