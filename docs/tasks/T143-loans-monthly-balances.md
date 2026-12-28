---
id: T143
title: "Loans: read, pick and compare the entered balances"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#monthly-balances
allow_deps: false
depends_on: [T127, T142]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
Build the five pure functions of `src/loans/SPEC.md` § Monthly balances (T127): `createLoanBalance`, `readLoanBalances`, `latestLoanBalance`, `yearEndLoanBalance` and `compareLoanBalances`.
Afterwards the module makes the document to store from a balance that the user of the app enters, reads the stored documents back, picks the balance for a day or for the end of a year, and
compares each balance with the forecast from the one before it. It builds on `loanScheduleFromConfig` and on the tolerance in the config (T142). The store part exists (T128).
Nothing calls the functions yet: the loan command (T144 writes its SPEC), payment detection, the year-end check and the planner's baseline need them.

In scope:
- The exports and types that MB1 names, in `src/loans/index.ts`, and the criteria MB1 to MB12.
- Tests with the synthetic examples of the SPEC (MN, MR, ML, MY and MC), and a property test for each T127 invariant.

Not in this task:
- Reading or writing the store: the caller passes the documents and today's date.
- Payment detection (LP1 to LP12) and the year-end check against the pre-filled tax return.
- Any change to how a schedule is computed, and any config field.
- A command, a page, and the runbook.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- § Monthly balances was approved with T127, so the spec phase copies MB1 to MB12 and changes the section only where it is wrong or not clear. [U]
- The numbers in the examples come from the SPEC. If the code gives another one, the phase stops and says so, and no expected value is changed to fit. [U]
- 12 criteria, so the task is not split. [U]
- No new fact, config option or ADR is needed. [L] (read in the section)
