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
PL1 to PL9 and the table of approved tests that change are in `src/loans/SPEC.md`.

- [ ] DL1 `src/loans/index.ts` also exports the function `loanPaymentDays` with the signature of § Planned payment days, and no other new name (adds to the list of YC1). The imports and the source checks of `src/loans` stay as they are. Two
      approved tests change, only as stated in "Approved tests that change (DL1)".
- [ ] DL2 PL1 to PL8 give the stated days: a short month and a leap year, both ends of the range, before the first payment, after the term, in a holiday, an empty range and a loan without a payment day.
- [ ] DL3 Rows: for the loans of PL1 to PL6 and balances above 0, the number of days after `asOf` and up to a day `d` equals `rows` of `compareLoanBalances` for a balance on `asOf` and one on `d`, as long as the schedule has not ended. For a loan
      with a rate from a fact series, the first row with a new rate is the one that follows the first of these days after `asOf` that is on or after the day before the new period (PL9).
- [ ] DL4 Payments: the `dueDay` of every payment that `findLoanPayments` gives for the loan is among the days of a range that holds it. Without payments, balances and `full` holidays, every day that `missingLoanPayments` gives for a range is among them.
- [ ] DL5 Each `days` that is not valid throws `TypeError` with a message that holds no value: a `from` or `to` that is not a calendar date, and a `from` after `to`.
- [ ] DL6 Property tests (fast-check) over generated loans and ranges: the days rise strictly, lie in the range and have exactly one in each calendar month that lies wholly in the range; for a loan that maps to a `term`, this holds for the months
      after that of the first payment. The result for a range is that for its two parts joined. The function changes no argument and accepts frozen ones.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement, done; it waits for the review of the branch.
- **Done:** all three steps of `docs/tasks/T212-plan.md`, without a deviation: `loanPaymentDays` in a file of its own, and the re-export instead of the stub. Commit "T212: give the planned payment days of a loan in a range". No test, helper or SPEC changed.
- **Approved tests, frozen** (from the tests phase, commit "T212: hand-off tests"):
  - `src/loans/planned-payment-days.exports.test.ts`: DL1, the signature (by the type checker).
  - `src/loans/amortisation.exports.test.ts` and `src/loans/monthly-balances.exports.test.ts` (approved, changed only as the table of DL1 says): DL1, the exported names.
  - `src/loans/planned-payment-days.test.ts`: DL2 (PL1 to PL8, and more cases of the same rules: short months, both ends of the range, the first payment, both forms of a loan, holidays and extras, the end of the calendar) and DL5.
  - `src/loans/planned-payment-days.agreement.test.ts`: DL3 (each day until the schedule ends for the loans of PL1 to PL6, PL9 and six more starts, generated loans) and DL4 (examples and generated cases).
  - `src/loans/planned-payment-days.properties.test.ts`: DL6, five properties.
  - `tests/helpers/planned-payment-days.ts`: Loan T, a reference that lists the days month by month, and the generator.
- **Next step:** the review of the branch against the SPEC and the plan.
- **Failing checks:** `pnpm test`: 9 of 20557 tests fail, all in B11 and B14 of `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md` § Known limits). `pnpm check` would stop there, so its parts were run one by one: `typecheck`, `lint`, `format:check`, `test:tools` (474), `test:golden` (11), `fixtures:check`, `secrets:scan` and `public:check` pass. `pnpm test src/loans`: all 1500 pass.
- **Files changed:** `src/loans/planned-payment-days.ts`, `src/loans/index.ts`, `docs/tasks/T212-loans-planned-payment-days.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The signature, the rules and the criteria come from T210 and are not chosen again here. The move changes no meaning; if a rule turns out to be wrong, the spec phase names the change. [U]
- The task waits for no open fact: on which days a loan is paid does not depend on how the tax counts interest. [V] (read in `src/loan-interest/SPEC.md` § Purpose)
- The module already finds these days for the payment detection (`src/loans/planned-days.ts`, internal), so no rule has to be written a second time. [V] (read there)
- Two approved tests change, as DL1 says: the lists of exported names in `src/loans/amortisation.exports.test.ts` and `src/loans/monthly-balances.exports.test.ts`. The spec phase checks that no other test lists them. [U]
- W1 to W9 were only partly checked with code in T210. If one differs in the tests phase, that phase stops and reports it. [V] (read in the task file of T210)
- The names of W1 to W9 and DL1 to DL6 are kept when `src/loans/SPEC.md` does not use them already; else the spec phase renames them and says so. [U]
- The risk is money: the days decide which interest is counted in an income year. [U]
- No new dependency, outside host or stored data. [U]

Decided in the spec phase, in an unattended run:
- W1 to W9 are now PL1 to PL9, because `src/loans/SPEC.md` already has W1 to W10 (T035). Loan A is now Loan T, because Loan A is another loan there. Loan F is the same loan in both files and is not described twice. DL1 to DL6 were free and keep their names. [V] (read in `src/loans/SPEC.md`)
- PL1 and PL2 name Loan Q of that file as the annuity with `monthly_payment_ore`, which T210 did not describe further. Loan T also has a `principal_ore`, which no rule reads. The days are the same. [U]
- DL3 is clearer, not different: the days that count for the new rate are those after `asOf`. Without that, a schedule that starts on a payment day just before the new period could be read as having the new rate on row 1, and § Row rate rules gives it on row 2. [U]
- DL6 is clearer, not different: a loan that maps to a `payment` has no first payment, so it has one day in every calendar month that lies wholly in the range, and "one" is exactly one. [U]
- PL1 to PL9 and the rules were compared by hand with `planned-days.ts`, `schedule-input.ts` and `payment-detection.ts`, and agree. They were not run with code: this role may not write a script. The tests phase runs them. [U]
- No other test lists the exported names of `src/loans`, so only the two named tests change. [V] (searched in `src`, `tests` and `scripts`)
- `src/loan-interest/SPEC.md` keeps a short § Planned payment days with a reference, because its draft names that section. Loans A, B, E and F stay there: R1 and the draft use them. [U]
- No ADR: no lasting decision is made here. No new fact, and no open question. [V]

Decided in the tests phase, in an unattended run:
- The tests use the days from 0001-01-01 to 9999-12-31. The SPEC does not say whether the year 0000 is a calendar date, and no loan needs it, so no test depends on it. [U]
- `days` are checked before everything else, also for a loan without a payment day (DL5), as § Thrown errors of payment detection says. [V] (read in `src/loans/SPEC.md`)
- For generated loans DL3 also compares after the end of the schedule: there `rows` stays at the number of rows of the schedule (§ Comparison rules). [V] (read in `src/loans/SPEC.md`)

Decided in the plan phase, in an unattended run:
- The function gets a file of its own, `src/loans/planned-payment-days.ts`, which only uses the internal helpers that exist. `missingLoanPayments` keeps its own loop, so no approved code changes. [U]
