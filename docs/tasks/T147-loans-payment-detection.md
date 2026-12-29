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
- **Phase and state:** spec phase done, second session; waits for the spec gate.
- **Done:** repaired the reason of the first spec gate (S6): LP1 now names both approved export tests that the new names make wrong, with the change to each.
  The first session corrected the section where it had two readings or none, and copied LP1 to LP12. Both commits: `T147: hand-off spec`.
- **Next step:** the spec gate, then the tests phase. That phase also changes the two tests in "Approved tests that change" of the SPEC.
- **Failing checks:** none known; only `pnpm public:check` was run, because this phase changes no code.
- **Files changed:** `src/loans/SPEC.md`, `docs/STATUS.md`, this file.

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

## Before first use
- Once the loan command shows payments, the user of the app checks with their own data, outside this repository, that the payments on each configured loan are recognised, above all with a `kid` rule.
