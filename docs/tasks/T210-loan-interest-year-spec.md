---
id: T210
title: "Loan interest: read the interest of an income year for the tax projection (spec)"
module: loan-interest
type: spec-only
risk: money
spec: src/loan-interest/SPEC.md#loan-interest-of-a-year
allow_deps: false
depends_on: [T207]
paths: []
created: 2027-01-02
source: roadmap G11
---
## Goal
Create `src/loan-interest/SPEC.md` and `src/loan-interest/CLAUDE.md` for the part that gives the tax projection the interest on each configured loan in one income year: what was paid according to the stored records, and a forecast for the
rest of the year. `projectTax` takes it as `loans` (`src/tax/SPEC.md` § Projection, `LoanYearInterest`), and neither `src/tax` nor `src/loans` may import what is needed to make it. It is the follow-up "Read the loan interest of a year for the
tax projection" in `src/tax/SPEC.md` § Out of scope, and § Loan interest of the year there, "What the caller passes", has the requirements. It builds on § Monthly balances, § Payment detection and § Schedule from config of
`src/loans/SPEC.md`. No code.

In scope:
- **The function or functions**, with types: the store, the config, the facts, the income year and the current day come in as arguments. The result has one element for each configured loan, in config order, in the form that `projectTax` takes.
  The spec decides whether reading and computing are two functions, as in `src/planner-baseline`, and what the result says next to that form, such as why a loan is `unknown`.
- **Reading.** Which accounts and balances are read, each once and one at a time, with the imported day before the records. Payments are looked for with all configured loans whose account was read, so that a record that fits two
  loans stays unclear. What an account or a balance that cannot be read means for its own loan and for the others.
- **The part that is paid**: `through`, the days that the records cover, and each reason that makes a loan `unknown`. The spec checks whether payment days before the year are needed too, as in `src/loans/SPEC.md` § The interest (of the
  year-end check), because an estimate can start from a balance of the year before.
- **The part that is ahead**: the balance that the schedule starts from, which rows belong to the rest of the year, and that each planned payment day of the year counts once, also with a late payment, one paid early, a payment holiday and an
  extra payment. A schedule row has no day today, so the spec says how a row gets its payment day without a copy of the rules of `src/loans`.
- **`rateLabel`**: the lowest label of the rate facts behind both parts, including a rate that is carried on. `divideLoanPayments` does not return the rates it used, so the spec says where they come from.
- Income years that are over, that are running and that have not begun, seen from the current day.
- A loan that is paid off, has no balance, has no detection rule or ends in the year. Interest is never 0 because something is missing.
- What `src/loans` would have to export for this, as an addition that changes no existing result. Each addition is named with its criteria and its own follow-up task, or the spec shows that none is needed.
- Wrong use, privacy, invariants, and synthetic examples worked out by hand. At most 12 acceptance criteria for each code task.
- § Out of scope with a `Follow-up task:` line for each code task, in the order in which they must be built, and what each one waits for.
- Small matching changes in `src/tax/SPEC.md` and in the `CLAUDE.md` files and specs that list who may import a module.

Not in this task:
- Code, and any change to `projectTax`, its types or TP1 to TP12. If a requirement of § Loan interest of the year turns out to be wrong, the spec corrects only that subsection and names the change.
- The own share of a loan, beyond passing on `own_interest_percent`: the projection applies it.
- The command that shows the projection (T211).
- The values of the facts. A facts task finds them.
- A new config field, and any write to the store.

## Acceptance criteria (copied from the approved SPEC section)
For the three follow-up tasks of `src/loan-interest/SPEC.md` § Out of scope. W1 to W9, R1 and X1 to X25 are in its § Synthetic examples.

Loans, the planned payment days in a range:
- [ ] DL1 `src/loans/index.ts` also exports the function `loanPaymentDays` with the signature above, and no other new name. The imports and the source checks of `src/loans` stay as they are. Two approved tests change, only as stated in the SPEC.
- [ ] DL2 W1 to W8 give the stated days: a short month and a leap year, both ends of the range, before the first payment, after the term, in a holiday, an empty range and a loan without a payment day.
- [ ] DL3 Rows: for the loans of W1 to W6 and balances above 0, the number of days after `asOf` and up to a day `d` equals `rows` of `compareLoanBalances` for a balance on `asOf` and one on `d`, as long as the schedule has not ended. For a loan with a
      rate from a fact series, the first row with a new rate is the one that follows the first of these days on or after the day before the new period (W9).
- [ ] DL4 Payments: the `dueDay` of every payment that `findLoanPayments` gives for the loan is among the days of a range that holds it. Without payments, balances and `full` holidays, every day that `missingLoanPayments` gives for a range is among them.
- [ ] DL5 Each `days` that is not valid throws `TypeError` with a message that holds no value: a `from` or `to` that is not a calendar date, and a `from` after `to`.
- [ ] DL6 Property tests (fast-check) over generated loans and ranges: the days rise strictly, lie in the range and have one in each calendar month that lies wholly in the range and after the month of the first payment. The result for a range is that for its two parts
      joined. The function changes no argument and accepts frozen ones.

Loan interest, the reading:
- [ ] YR1 `src/loan-interest/index.ts` exports the function `readLoanInterestData` and the types `LoanInterestReadError`, `LoanAccountData`, `LoanBalanceData` and `LoanInterestData`, and nothing else. The module imports only what
      `src/loan-interest/CLAUDE.md` allows, and uses no clock, no randomness, no process and no console.
- [ ] YR2 The store calls of R1 are exactly the stated ones, in that order, and none starts before the one before it has answered. An account that two loans name is read once. No other function of the store is called, and without a loan none is.
- [ ] YR3 `importedTo`, `records` and `balances` are what `storedImportedTo`, `storedRecords` and `readLoanBalances` give. For an account without an imported day (never imported, or only incomplete answers) `records` is `[]` and `imports.records` is not
      called. A loan without entries has `balances` `[]`.
- [ ] YR4 For each store call, each of these makes only that account or loan `not-read` with `storage`: the call gives an error, throws, or rejects. All later reads are made, and the promise never rejects.
- [ ] YR5 A stored state, record or loan document that is not valid gives `stored-invalid` for its account or loan only. A `not-read` element has exactly its three keys, and no marker placed in the store's errors and documents is in the result.
- [ ] YR6 When an import is saved between any two store calls, the read succeeds, and the records of an account hold every record of the import that saved its `importedTo`.

Loan interest, the interest of a year:
- [ ] IY1 `src/loan-interest/index.ts` also exports the function `loanInterestOfYear` and the types `LoanInterestReason`, `UnknownLoanInterest` and `LoanInterestOfYear`, and nothing else. `LoanYearInterest` is that of `src/tax`. The imports and the source
      checks of YR1 hold for the new code. Of the approved tests only the lists of exported names of YR1 change: they get these names.
- [ ] IY2 X1 gives exactly the stated object. With several loans, `loans` has one element for each in their order, and `unknown` one for each unknown loan in the same order. `ownShare` is that of the config, null included, also for an unknown loan. Without a
      loan both lists are empty.
- [ ] IY3 Years: X2 to X5 give the stated parts for a year that has not begun, one that has just begun, one that is over and one whose import stopped, and for an account without an imported day. Records after the imported day or after `today`, and balances after
      `today`, change nothing (X6).
- [ ] IY4 Each payment day counts once: X7 to X9 give the stated amounts for a late payment before and after it comes, on the last day on which it can come and the day before that, for an early payment, and for payments that cross the end of a year.
- [ ] IY5 Extra payments and holidays: X10 to X13 give the stated amounts, for an extra payment that was made and one that is planned, and for a holiday of each kind that is ahead or over.
- [ ] IY6 The balance of the forecast is the newest one before the first day ahead, in each of X1, X3, X7, X11 and X13. X14 and X15 give `no-balance`.
- [ ] IY7 The end of a loan: X16 to X18 give the stated amounts or reasons for a loan that was paid off, one that ends in the year by its forecast, and one whose term has ended with debt left.
- [ ] IY8 Gaps: X19 to X21 give the stated reasons. Each of the five gaps alone makes the loan unknown. A `not-covered` gap that lacks only days after `T` does not. A missing payment day before the year does when the estimate needs it.
- [ ] IY9 Failures: X22 to X24 give the stated reasons, all that apply and in the stated order. A loan that cannot be read or computed leaves the results of the others as they are, and a record that fits it and another loan stays unclear for the other.
- [ ] IY10 `rateLabel`: each row of X25 gives the stated label.
- [ ] IY11 Each wrong use of § Wrong use throws `TypeError` with the name of the argument and without a value, in the stated order, also when every loan would be unknown. With markers in the record ids, descriptions, fields, account ids, nicknames and
      matchers, no marker is in a message or in a result.
- [ ] IY12 Property tests (fast-check) check every invariant of `src/loan-interest/SPEC.md`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; ready for the spec gate.
- **Done:** `src/loan-interest/SPEC.md` and its `CLAUDE.md`, with two functions, one addition to `src/loans`, and criteria for three code tasks. Matching changes in `src/tax` and `src/loans` (SPEC and `CLAUDE.md`). Commit "T210: hand-off spec".
- **Next step:** the gate. After the merge, the follow-up tasks of `src/loan-interest/SPEC.md` § Out of scope, in their order. The first two wait for nothing. The third waits for `projectTax` and for two facts: `pnpm task facts tax.interest_deduction.timing` and
  `pnpm task facts tax.interest_deduction.loan_fees`.
- **Checked:** the amounts of X1 to X21 and X25 with the functions of `src/loans`, by a throw-away evaluation that wrote no file. So was the invariant that no payment day is lost or counted twice: for every imported day of about 14 months, with five payment days and six
  kinds of loan. R1, W5 to W7, W9 and X22 to X24 as a whole were only worked out by hand, apart from the `RangeError` of X24. The tests phases confirm all of them and stop if one differs.
- **Failing checks:** none known; only text changed.
- **Files changed:** `src/loan-interest/SPEC.md`, `src/loan-interest/CLAUDE.md`, `src/tax/SPEC.md`, `src/tax/CLAUDE.md`, `src/loans/SPEC.md`, `src/loans/CLAUDE.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- A module of its own, as `src/planner-baseline` is for the planner: it needs `config`, `ingest`, `loans` and `store` together, and a page may want the same result later. The SPEC of the tax module leaves the choice to this spec. Should the
  spec phase find that another place is better, it says so here; the file named in `spec:` stays the one that is written. [U]
- The facts `tax.interest_deduction.timing` and `tax.interest_deduction.loan_fees` are still [?]. [V] (read in `data/facts.json` on 2027-01-02) `src/tax/SPEC.md` § Rules that are not in data yet lists this part under "Cannot be built without
  it". This is read as: the spec can be written now, as T157 did, and the code waits. [U]
- The spec says which of its rules depend on those two facts, and what would change when interest counts by the day on which it is due, or when fees count as interest. It relies on neither. [U]
- `docs/facts-log.md` (2026-12-29) has a first reading of both facts that the second check did not confirm. It is a lead only: it may not be used as a value or with a label. [V] (read there)
- The result type `LoanYearInterest` belongs to `src/tax` and exists only in its SPEC so far, so the code also waits for the task that builds `projectTax`. `src/loans` exports another type with the same name, for the year-end check; the spec
  keeps the two apart. [V] (read in `src/tax/index.ts` and `src/loans/index.ts`)
- The amounts are for the whole loan, and they are estimates. [V] (read in `src/tax/SPEC.md` § Projection)
- The risk is money: the interest lowers the projected tax. [U]
- No new dependency, outside host or stored document is expected. If a decision of the owner is needed, the spec phase stops with an `OWNER:` line. [U]

Decided in the spec phase, in an unattended run:
- The module stays `src/loan-interest`. Reading and computing are two functions; one read serves several years. [U]
- 24 criteria, divided over three code tasks (6, 6 and 12), because each part can be tested and merged on its own, and the first two need neither the facts nor `projectTax`. [U]
- A failure to read affects only its own account or loan, unlike in `src/planner-baseline`, because the projection knows an unknown interest for each loan. [U]
- Without an imported day the records are not read, as in the loan command, and the forecast is for the whole year. [U]
- `checkLoanYear` gives the interest that was paid, the gaps, the payment days needed before the year, and the rates with their labels. So `divideLoanPayments` does not change. [V] (read in `src/loans/year-end-interest.ts`)
- `missingLoanPayments` gives the payment days without a payment, when it is called with a longer range than the records cover. [V] (read in `src/loans/payment-detection.ts`)
- One addition to `src/loans` is needed: `loanPaymentDays`, because a schedule row has no day and a copy of the rules for payment days is not wanted. Its criteria are in the new SPEC, and its own task moves them. [U]
- The forecast starts from the newest balance before the first payment day that it counts, and not from the newest on or before `through`: that one has no row for a payment that is late. § Loan interest of the year in `src/tax/SPEC.md` is
  corrected, with three smaller changes that it names. The types, `projectTax` and TP1 to TP12 are unchanged. [U]
- A payment of late December that is not seen yet makes the year unknown until it comes or is missing, because `ahead` must be null with `through` 31 December. [U]
- A year that is over, but whose import stopped in it, keeps a forecast for the rest, and `through` shows it. [U]
- Every reason is listed, and not only the first, so that the user of the app can repair all of them at once. An amount outside the safe range is a reason of its own loan, as in the loan command. [U]
- Interest is counted by the day of the payment and without fees, as `src/tax/SPEC.md` says. The SPEC has a table of what changes when the two facts say otherwise. [U]
- A loan without a detection rule cannot occur: the config refuses it. [V] (read in `src/config/SPEC.md`)
- No ADR, no new fact and no config field: nothing here changes an accepted decision. [V]
