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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is approved (T129), so the spec phase only copies LP1 to LP12 and corrects what no longer fits the code since T143 [U].
- The facts `payments.norway.iban_format` and `enable_banking.api.transaction_payment_reference` do not block this task: the SPEC says what the functions do while they are not confirmed [U].

## Before first use
- Once the loan command shows payments, the user of the app checks with their own data, outside this repository, that the payments on each configured loan are recognised, above all with a `kid` rule.
