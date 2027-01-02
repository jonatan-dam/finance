---
id: T213
title: "Loan interest: read the accounts and balances of the loans"
module: loan-interest
type: feature
risk: money
spec: src/loan-interest/SPEC.md#loan-interest-of-a-year
allow_deps: false
depends_on: [T210]
paths: []
created: 2027-01-02
source: roadmap G11
---
## Goal
The new module `src/loan-interest` gets its first code: `readLoanInterestData(store, loans)` reads from the store what the interest of any income year needs. That is the imported day and the records of each account that a loan names, and the
entered balances of each loan. An account or a loan that cannot be read is marked with its reason and does not stop the others. T210 specified it in `src/loan-interest/SPEC.md` § Loan interest of a year, with YR1 to YR6 and the example R1.
It builds on `storedImportedTo` and `storedRecords` of `src/ingest` and on `readLoanBalances` of `src/loans`.

The spec phase checks that YR1 to YR6 still fit the code of these three functions and of the store, and copies the criteria.

Not in this task:
- The interest of an income year (`loanInterestOfYear`) and its types: it is a draft in the same file, without criteria, and waits for two facts.
- The planned payment days of a loan (T212), and any other change in `src/loans`, `src/ingest` or `src/store`.
- The command that shows the projection, and any output.
- Any write to the store, a new stored document, or a new config field.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The signature, the order of the reads, the errors and the criteria come from T210 and are not chosen again here. [U]
- The task waits for no open fact and not for `projectTax`: what is read does not depend on them. [V] (read in `src/loan-interest/SPEC.md` § Purpose and § Out of scope)
- It does not build on T212, so it can run while that one waits. T212 moves § Planned payment days out of the same SPEC file; this task leaves that section, DL1 to DL6 and W1 to W9 alone, and changes only the lines about the reading. [U]
- `storedImportedTo`, `storedRecords` and `readLoanBalances` are exported already. [V] (read in `src/ingest/index.ts` and `src/loans/index.ts`)
- The imports are those that `src/loan-interest/CLAUDE.md` allows. "No code yet" in that file and in the SPEC is corrected by this task. [U]
- The risk is money: a payment that is not read would make the interest of a year too low. [U]
- No new dependency, outside host or port, and no new way to store a secret: the caller opens the store. [U]
