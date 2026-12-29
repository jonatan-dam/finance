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
From `src/loans/SPEC.md` § Acceptance criteria, Monthly balances (T127). The tables MN, MR, ML, MY and MC are in § Synthetic examples there.

- [ ] MB1 Exports and imports: `src/loans/index.ts` exports the five functions and four types of § Monthly balances with exactly those signatures, besides
      the names of B16, and nothing else. Imports stay as in N10. The rest of A16 (no `Date`, no `Math.random`, no floating point on money, no rate
      literal) holds for the new code. The tests phase changes only the approved list of runtime exports to match.
- [ ] MB2 New entry: MN1 to MN4 give the stated documents, each with exactly four keys. `today` is accepted as `day`, 0 as a balance, null as a
      withdrawal, and a day before `start_date`.
- [ ] MB3 Refusals: MN5 to MN9 give the stated error, in the order of the table. An error has no key but `kind` and `field`, and holds nothing that was
      entered.
- [ ] MB4 Which entry counts: MR1 to MR6 give the stated lists: the last one added for a day, both of two days in one month, an earlier day put in its
      place, a withdrawn day, and a day entered again after that.
- [ ] MB5 Stored documents that are not valid: each case of MR7 gives exactly `{ kind: "stored-invalid" }`, also when a valid document for the same day
      was added later. No documents give an empty list.
- [ ] MB6 `latestLoanBalance`: ML1 to ML4 give the stated balance or null.
- [ ] MB7 `yearEndLoanBalance`: MY1 to MY8 give the stated balance or null.
- [ ] MB8 Payment days: MC1 to MC8 give the stated `rows`, `expected` and `difference`, with a payment day between two balances, on the day of either one,
      the day before, and in a shorter month.
- [ ] MB9 Interest, rates and holidays: MC9 to MC13 give the stated results. `rateSteps` holds only the steps of the counted rows, a carried one included.
- [ ] MB10 Extras: MC14 to MC19 give the stated `expected`. An extra dated on or before `b.day` and after `from.day` is counted once, before and after the
      next payment day.
- [ ] MB11 First, no forecast, ended and tolerance: MC20 to MC28 give the stated results. The error of `no-forecast` deep-equals the one of
      `loanScheduleFromConfig`. A list with a `no-forecast` in it goes on with the next balance.
- [ ] MB12 Wrong arguments and properties: each `TypeError` of "Thrown errors" is thrown, with a message that holds none of the values, also for an invalid
      `today` with an entry that would be refused. No function changes an argument, and all accept frozen ones. Property tests (fast-check) check every T127
      invariant over the loans, series and dates of D18, with 1 to 6 balances from 0 to 10¹² øre and tolerances from 0 to 10⁹ øre.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done, ready for the spec gate.
- **Done:** § Monthly balances of `src/loans/SPEC.md` checked against the store part (T128), the tolerance (T142) and the schedule code; a few rules made
  clearer (see Decisions); MB1 to MB12 copied to this file. Commit: `T143: hand-off spec`.
- **Next step:** the spec gate, then the tests phase: tests for MB1 to MB12 with the examples MN, MR, ML, MY and MC and the T127 invariants. Of the approved
  tests only the list of runtime exports in `src/loans/amortisation.exports.test.ts` changes.
- **Failing checks:** none known. No code changed, so no test was run.
- **Files changed:** `src/loans/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- § Monthly balances was approved with T127, so the spec phase copies MB1 to MB12 and changes the section only where it is wrong or not clear. [U]
- The numbers in the examples come from the SPEC. If the code gives another one, the phase stops and says so, and no expected value is changed to fit. [U]
- 12 criteria, so the task is not split. [U]
- No new fact, config option or ADR is needed. [L] (read in the section)

Decided in the spec phase, without an interview:
- The section stays as approved, apart from the points below and the lines that still called T128 and T142 future work. No example value and no signature
  changed. [V]
- The `TypeError` checks come before everything else, so an invalid `today` throws also when the entry would be refused, and one wrong balance throws for the
  whole list. The SPEC did not give the order. [U]
- A `day` in `balances` that is not a valid calendar date is a `TypeError` too, because whether the days rise cannot be decided otherwise. The amounts in
  `balances` are not checked again. [U]
- Several late extras are subtracted one at a time, stopping at 0. Their sum could be above the safe range, and core `add` throws then. [U]
- An element of the result of `readLoanBalances` has exactly the keys `loanId`, `day` and `balance`. [U]
- Where an MC row does not state `difference` or `large`, they follow from comparison rule 6. [U]
- The MC numbers were not computed again in this phase: the guard allows this role no scratch script. T127 computed them with `loanScheduleFromConfig`, and
  the files that compute a schedule have not changed since T040, which is before T127. [V] (git log)
