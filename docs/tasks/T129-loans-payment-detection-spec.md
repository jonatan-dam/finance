---
id: T129
title: "Loans: recognise loan payments in the stored records (spec)"
module: loans
type: spec-only
risk: money
spec: src/loans/SPEC.md#payment-detection
allow_deps: false
depends_on: [T127]
paths: []
created: 2026-12-28
source: roadmap G8
---
## Goal
Write the section § Payment detection of `src/loans/SPEC.md`, which today says only that it is to be done. It says how the payments on a loan are recognised
in the stored records by the rules in `loans[].detection` of the config (`src/config/SPEC.md`), and how a recognised payment is divided into interest, principal and
fee. Roadmap G8 asks for this, and the year-end check needs the interest of the year from it. The section builds on the stored records of
`src/ingest` (§ Stored records) and on the entered balances of § Monthly balances (T127). No code.

In scope:
- Which records can be a payment: the account of `from_account`, the direction of the money, and only booked records or also pending ones.
- What each of `payee_account`, `kid` and `payee_name_contains` is compared with, by the names of the fields that a route delivers, and what several of them
  together mean. The list of fields of the aggregator's route (`src/adapters/enable-banking/SPEC.md`, `ENABLE_BANKING_FIELDS`) has no field for a KID, and an
  account there can be an IBAN or another number. The section says what a rule does when the record does not have what it needs.
- How spaces, upper and lower case and the two ways to write a Norwegian account number are handled.
- A record that fits two loans, two payments in one month, a payment that comes late or is missing, an extra payment, and money that comes back. What is not
  certain is reported as such and never given to a loan by guess.
- The division of a payment: interest from the balance and the rate that apply then, the fee of the config, and the rest as principal, so that the parts
  add up to the payment exactly in øre. What happens when there is no balance entry before the payment, or no rate. A divided payment is an estimate and is named so.
- How the stored records reach the function, because `src/loans` may not import `src/ingest`, and whether a result is stored or computed again each time.
- What the later pieces need from it: the payments of a loan between two balance entries, and those of a calendar year.
- What may be shown or logged: never an account number, a KID or a text from the bank.
- At most 12 acceptance criteria, with invariants and synthetic examples.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built.

Not in this task:
- Code, and a new field in the config or in an adapter. If the section finds that one is needed, it gets a follow-up line.
- The year-end check, which has a spec task of its own after this one.
- Any change to a record, to the budget in Actual or to how transfers between the user's own accounts are matched.
- Finding loans that are not in the config.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The rules come only from the config: no payee account, KID or name of a lender is in the code, the SPEC or a fixture. Examples use invented values that cannot be
  a real account number. [V] (`src/loans/CLAUDE.md`)
- Every matcher that a loan has must fit, so that a second matcher makes a rule stricter and never wider. [U]
- The caller reads the records and passes them in, so the rule about imports of `src/loans` stays as it is and the function needs no store or clock. [U]
- Payments are computed again from the stored records each time and not stored, like the pairs of transfers (`src/reconcile/SPEC.md` § Transfer matching). A change of
  a rule in the config then needs no repair of stored data. [U]
- The entered balance stays the source of truth. A recognised payment explains a difference and never changes an entry. [U]
- Whether a bank delivers the KID of a payment at all, and in which field, is not known. [?] The section must work without it, and a check by hand with the
  user's own data finds out. No real data is used for it in this repository.
