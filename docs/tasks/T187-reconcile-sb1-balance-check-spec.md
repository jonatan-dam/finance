---
id: T187
title: "Reconcile: balance check for accounts on the SB1 route (spec)"
module: reconcile
type: spec-only
risk: money
spec: src/reconcile/SPEC.md#sb1-balance-check
allow_deps: false
depends_on: [T186]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Specify in `src/reconcile/SPEC.md` how the balance check (§ Balance check) treats an account at a bank with the adapter `sb1`, so that `pnpm finance:check` checks it like one at the aggregator. The follow-up line
"Balance check for accounts on the SB1 route" in `src/adapters/sb1/SPEC.md` § Out of scope asks for it: which balance and which sign the profile names, what the default is, and what happens with an item that the bank's
balance counts on a later day than the day on which it was performed. The new part gets the anchor `sb1-balance-check`. No code.

In scope:
- What the stored balances and records of this route look like to the check: the two names in `SB1_BALANCE_TYPES`, a `referenceDate` that is always null, a sign that is kept as delivered, and a `bookingDate` that is the
  day on which the item was performed.
- The profile: which `balance_type` and `balance_check` the user of the app sets, and what the check says for `profile: null` and for a profile without `balance_type` or without `balance_check`. `checkBank` fills in
  "balance" for the import, but `balanceCheckRules` reads the config, so the spec says whether these two may differ.
- While it is unknown which balance is the booked one, whether either includes pending items, and which sign a debt has (fact `sb1.personal_client.api.balance_fields`): the result stays `unknown`, and nothing is guessed.
- An item that is listed as booked before or after the balance counts it, worked through the rules of §Which records count for a balance, §Which balances are used and §Gaps. For each case the spec says whether the result
  is right, `unconfirmed`, or a confirmed gap that is solved later, and what the user of the app can do.
- The balance of an answer that was not complete: a reference to `src/ingest/SPEC.md` § Incomplete answer, What it means for the readers, and whether anything more is needed on this route.
- Whether the comparison after a push (`src/push-command/SPEC.md` §What is compared), which uses the same rules, needs a note too.
- Whether code has to change. If the present code already does all of this, the spec says so, and a `Follow-up task:` line asks for a tests-only task with the criteria, or says why no test is needed. If code has to change,
  the line names one code task with at most 12 criteria, the approved tests that change, invariants and synthetic examples.
- What the user of the app checks by hand before `balance_check` is set for such a bank, as a short list that the runbook can take over (T188).
- The follow-up line in `src/adapters/sb1/SPEC.md` § Out of scope, and the text there and in `src/reconcile/SPEC.md` that this part makes wrong.

Not in this task:
- Code and tests.
- Any change to what the check does for an account at the aggregator, or to which balance the import saves.
- A branch on a bank or an adapter in `src/reconcile`: bank behaviour comes from the profile only (ADR 0003), and the module may not import an adapter.
- Checking a balance that includes pending items, credit cards on this route, and loans.
- Marking in the store which answers were complete: a follow-up task of `src/ingest/SPEC.md` § Out of scope of an incomplete answer.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- It waits for T186, because both change `src/adapters/sb1/SPEC.md` § Out of scope, and T186 also changes the text of the check command on accounts that are not imported. [U]
- Recommended: the default profile stays without `balance_check`, so an account with `profile: null` is `unknown` with `not-configured`, as at the aggregator. The user of the app sets the two fields after a check by hand. [U]
- The check compares by the number of the stored response and not by the booking date, so a day of performance in place of a booking day probably needs no new rule. [L] (`src/reconcile/SPEC.md` §Which records count for a balance)
- The risk is money, because the result says whether amounts agree. [U]
- No new config option, fact or dependency is expected. If the spec phase finds that one of the owner's decisions is needed, it stops with an `OWNER:` line. [U]
