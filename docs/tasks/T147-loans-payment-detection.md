---
id: T147
title: "Loans: find, divide and add up the payments on a loan"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#payment-detection
allow_deps: false
depends_on: [T127, T129, T143]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
Build the four pure functions of `src/loans/SPEC.md` § Payment detection (T129): `findLoanPayments`, `divideLoanPayments`, `missingLoanPayments` and `totalLoanPayments`. Afterwards the module recognises the
payments on each loan in the stored records by the rules in `loans[].detection` of the config, estimates the fee, interest and principal of each payment from the entered balances and the rate, names the
payment days without a payment, and adds up the payments of a range of days. What is not certain is reported as unclear and never given to a loan. It builds on the balances that `readLoanBalances` returns
(T143) and on `resolveLoanRate`. Nothing calls the functions yet: showing the payments in the loan command, the year-end check and the planner's baseline need them.

In scope:
- The exports and types that LP1 names, in `src/loans/index.ts`, and the criteria LP1 to LP12.
- Tests with the synthetic examples of the SPEC (PF, PD, PS, PM and PT), and a property test for each T129 invariant.

Not in this task:
- Reading the store or the records: the caller passes them. `src/loans` does not import `src/ingest`.
- Showing the payments in the loan command, and the year-end check against the pre-filled tax return. Each has a spec task of its own later.
- A field for the payment reference in an adapter, and any new config field.
- Storing a result, and any change to a record, to an entered balance or to how a schedule or a comparison is computed.

## Acceptance criteria (copied from the approved SPEC section)
From `src/loans/SPEC.md` § Acceptance criteria, Payment detection (T129). The tables PF, PD, PS, PM and PT are in § Synthetic examples there.

- [ ] LP1 Exports and imports (adds to the list of MB1): `src/loans/index.ts` also exports the four functions and nine types of § Payment detection with
      exactly those signatures, and nothing else. `LoanPaymentRecord` has exactly its seven keys, each with the type that `IngestRecord` gives it. Imports
      stay as in N10, and the rest of A16 (no `Date`, no `Math.random`, no floating point on money, no rate literal) holds for the new code. The tests phase
      changes two approved tests, only as stated in "Approved tests that change", below the criteria in the SPEC.
- [ ] LP2 Matchers: PF1 to PF6 give the stated lists: the ways to write an account number, a KID alone and inside a longer number, a name in the name field
      and in the description, and fields that are null or absent.
- [ ] LP3 Not certain: PF7 to PF9 give one unclear record with the stated candidates and `notFound`, and no payment.
- [ ] LP4 Which records: PF10 to PF12 give the stated results for money that comes back, for pending and vanished records, amount 0 and another account,
      and for the order of the lists.
- [ ] LP5 Due day: PD1 to PD7 give the stated `dueDay`, with a tie, a shorter month, a day before the first payment and a loan without a planned payment day.
- [ ] LP6 Division: PS1 to PS6 give the stated parts: on time, late, early, on the day of a balance, twice in one period and after a missing payment.
- [ ] LP7 Fee, rates and holidays: PS7 to PS11, PS18 and PS19 give the stated parts.
- [ ] LP8 Not divided: PS12 to PS17 and PS20 give the stated reasons, and the next balance starts the estimate afresh.
- [ ] LP9 Missing payments: PM1 to PM9 give the stated days.
- [ ] LP10 Totals: PT1 to PT6 give the stated amounts and numbers, by `day` and with both ends of `days` included.
- [ ] LP11 Wrong arguments and privacy: each `TypeError` of "Thrown errors of payment detection" is thrown. With distinctive markers in `description`, in
      every value of `fields` and in the three matchers, no marker is in a message or in a result.
- [ ] LP12 Properties: no function changes an argument, and all accept frozen ones. Property tests (fast-check) check every T129 invariant over the loans,
      series, dates and holidays of D18, with 1 to 3 loans, 0 to 20 records and 0 to 4 balances.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done, ready for review. All 6 steps of the plan are done.
- **Done:** the four functions, for LP1 to LP12. Commits: `T147: shared helpers for the planned payment days`, `T147: compare a record with the detection
  rules of a loan`, `T147: find, divide, miss and total the payments on a loan`. No approved test, helper, fixture or SPEC changed.
- **Next step:** the review of the branch.
- **Failing checks:** `pnpm test`: 9 of 15 688 tests fail, all in B11 and B14 of `src/actual-sync`, which are known to fail in the AI sandbox only. The parts of
  `pnpm check` were run separately because of that. All 1345 tests of `src/loans` pass, and so do `typecheck`, `lint`, `format:check`, `test:tools`,
  `test:golden`, `fixtures:check`, `secrets:scan` and `public:check`.
- **Files changed:** `src/loans/planned-days.ts`, `src/loans/payment-matchers.ts`, `src/loans/payment-detection.ts`, `src/loans/payment-division.ts` (new);
  `src/loans/schedule-input.ts`, `src/loans/monthly-balances.ts`, `src/loans/index.ts`; `docs/STATUS.md`, this file.

The tests (from the tests phase):
  - `src/loans/amortisation.exports.test.ts`: LP1, the runtime exports. Only the approved list grew, by the four functions; its source checks (N10, A16)
    cover the new code too.
  - `src/loans/monthly-balances.exports.test.ts`: LP1, the list of all names, now 21 runtime names and 34 types. Only the list, the titles and a comment changed.
  - `src/loans/payment-detection.exports.test.ts`: LP1, the nine types, the four signatures, and `LoanPaymentRecord` next to `IngestRecord`.
  - `src/loans/payment-detection.find.test.ts`: LP2 (PF1 to PF6), LP3 (PF7 to PF9), LP4 (PF10 to PF12) and LP5 (PD1 to PD7), with the limits of each matcher.
  - `src/loans/payment-detection.divide.test.ts`: LP6 (PS1 to PS6), LP7 (PS7 to PS11, PS18, PS19) and LP8 (PS12 to PS17, PS20), and more cases of the same rules.
  - `src/loans/payment-detection.missing.test.ts`: LP9 (PM1 to PM9), and the ends of a due day, a holiday and a balance.
  - `src/loans/payment-detection.totals.test.ts`: LP10 (PT1 to PT6), and a sum at the end of the safe range.
  - `src/loans/payment-detection.arguments.test.ts`: LP11, the thrown errors and the markers; the frozen and unchanged arguments of LP12.
  - `src/loans/payment-detection.properties.test.ts`: LP12, one or more properties for each T129 invariant, and a check that the cases cover every kind of result.
  - `tests/helpers/payment-detection.ts` has the loans and record R of the examples and a reference for the due day; `payment-detection-cases.ts` the generated cases.
- Proof: 256 tests in 9 files pass with the throwaway implementation. Shown to fail: 224 on the stubs, 2 on 42 deliberate faults, 13 by the type check only.
  Not checked (names that existed before): 17. Slow (over 1 s): none.

## Decisions and assumptions (with labels)
- The section is approved (T129), so the spec phase only copies LP1 to LP12 and corrects what no longer fits the code since T143 [U].
- The facts `payments.norway.iban_format` and `enable_banking.api.transaction_payment_reference` do not block this task: the SPEC says what the functions do while they are not confirmed [U].

Decided in the spec phase, without an interview:
- No signature and no expected value of an existing example changed. Added: a third description in PF4, and the rows PD7, PS20 and PT6. [V]
- A loan whose first payment would be after 9999-12-31 has no planned payment day, so no `dueDay` exists. No record is read for it. The SPEC had no answer, and
  the config accepts such a date. [U]
- When a return and a missing rate meet in one group, their place in `payments` decides the reason. A missing rate counts from the first payment that it stops. [U]
- A return does not make a period paid, as in § Missing payments. [U]
- A KID fits when it stands alone at one place at least, also when it is inside a longer number at another. [U]
- `totalLoanPayments` ignores a division of another loan's payment, as the other lists are treated, so a caller can pass the divisions of all loans. [U]
- The `TypeError` checks come before everything else, as in § Monthly balances. Two records with the same `accountId` and `id` throw also when they are not read.
  The elements of `payments`, `divisions` and `unclear` are not checked. [U]
- The examples were computed again by hand from the rules and agree. They were not run; the tests phase does that. [L]
- LP1 changes two approved tests: the runtime list in `amortisation.exports.test.ts`, and the list of all names in `monthly-balances.exports.test.ts` (T143).
  A search of `src` and `tests` for lists of this module's exports found no other. The tests were not run with the new names. [L]
- Both lists stay complete, so "and nothing else" is still checked for functions and for types. [U]
- 12 criteria, so the task is not split. No new fact, config option or ADR. [U]

Decided in the tests phase:
- Every example of the SPEC (PF, PD, PS, PM and PT) agreed with its rules when it was run; no question for the SPEC came up. No approved test outside the two
  that LP1 names had to change. [V] (`pnpm test:prove` on 2026-12-29)
- The examples stand in the test files, as for the other loans tests, and not in a fixture file. All of them are invented. [U]
- The tests of `divideLoanPayments`, `missingLoanPayments` and `totalLoanPayments` build their payments and divisions with a helper, so an error in one
  function does not fail the examples of another. The property tests use the functions together. [U]
- The forecast property runs 1000 cases instead of 200, because few cases of D18 have an extra payment in a full holiday. [U]

Decided in the plan phase:
- Four new internal files (planned days, matchers, detection, division), so that the text rules and the money rules can be reviewed apart. [U]
- The rule for which form a loan maps to is taken out of `scheduleInputFromConfig` into a helper that both use, so it is not written twice. The behaviour
  stays the same. [U]
- The day-number arithmetic is written again in `src/loans`, because the module may not import `src/ingest` and `src/core` has no dates yet. [V] (repository source)

Decided in the implement phase:
- The character before a KID is taken out of the text and tested alone, not with a pattern that ends in `$` as the plan suggests: in Node 26.13.1
  `/[\p{L}\p{N}]$/u` does not match a letter or digit of two code units. [V] (local run, 2026-12-29)
- Steps 3 and 4 of the plan are in one commit, not two. [V]
- When two payments have the same due day, the earliest one decides whether the period was paid before the balance: "a payment" in the SPEC is any of them. [U]

## Before first use
- Once the loan command shows payments, the user of the app checks with their own data, outside this repository, that the payments on each configured loan are recognised, above all with a `kid` rule.
