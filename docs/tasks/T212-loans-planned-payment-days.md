---
id: T212
title: "Loans: the planned payment days in a range"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#planned-payment-days
allow_deps: false
depends_on: [T210]
paths: []
created: 2027-01-02
source: roadmap G11
---
## Goal
`src/loans` also exports `loanPaymentDays(loan, days)`, which gives the planned payment days of a configured loan in a range of days. The interest of an income year, which the tax projection needs, has to know on which day each row of a
schedule is paid, and a row holds no day. T210 specified the function in `src/loan-interest/SPEC.md` § Planned payment days, with DL1 to DL6 and the examples W1 to W9. It builds on § Row rate rules and § Due day of `src/loans/SPEC.md`.

The spec phase first moves that section, DL1 to DL6 with the table of approved tests that change, the invariant and the examples W1 to W9 with their loans to `src/loans/SPEC.md`, under the anchor `planned-payment-days`. In
`src/loan-interest/SPEC.md` a reference takes their place, and the loans that other parts of that file still use stay there. It also brings the follow-up lines in both files in line.

Not in this task:
- A change to a result, a type or a rule of an existing function of `src/loans`, or to the import rules of the module.
- The reading of the stored data (T213), and the interest of an income year: that is a draft in `src/loan-interest/SPEC.md`, from which nothing is built.
- A new fact, config field or stored document.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The signature, the rules and the criteria come from T210 and are not chosen again here. The move changes no meaning; if a rule turns out to be wrong, the spec phase names the change. [U]
- The task waits for no open fact: on which days a loan is paid does not depend on how the tax counts interest. [V] (read in `src/loan-interest/SPEC.md` § Purpose)
- The module already finds these days for the payment detection (`src/loans/planned-days.ts`, internal), so no rule has to be written a second time. [V] (read there)
- Two approved tests change, as DL1 says: the lists of exported names in `src/loans/amortisation.exports.test.ts` and `src/loans/monthly-balances.exports.test.ts`. The spec phase checks that no other test lists them. [U]
- W1 to W9 were only partly checked with code in T210. If one differs in the tests phase, that phase stops and reports it. [V] (read in the task file of T210)
- The names of W1 to W9 and DL1 to DL6 are kept when `src/loans/SPEC.md` does not use them already; else the spec phase renames them and says so. [U]
- The risk is money: the days decide which interest is counted in an income year. [U]
- No new dependency, outside host or stored data. [U]
