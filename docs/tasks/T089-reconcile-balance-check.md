---
id: T089
title: "Reconcile: balance check of stored records"
module: reconcile
type: feature
risk: money
spec: src/reconcile/SPEC.md#balance-check
allow_deps: false
depends_on: [T087, T088]
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
The app can compare, for each configured account, how much the bank's balance changed with the booked records that were stored in
between, and reports each difference in øre with the days between which it arose. This builds § Balance check of
`src/reconcile/SPEC.md` (BC1 to BC12, approved in T085): `compareBalances`, `balanceCheckRules` and `checkBalances`. It only reads the
store, and never corrects anything. It is the third follow-up task of the balance check in § Out of scope there. It builds on the
config fields of T087, `storedImportedTo` of T088, `storedRecords` (T067) and `imports.balances` of the store (T065).

The task also corrects one comment in `src/core/types.ts`, as that follow-up task says: the comment of `AccountBalance.amount` gets
the text of `src/core/SPEC.md`. The type does not change.

Not in this task:
- The command that runs the check and shows the result (`src/check-command`). Until then nothing starts the check.
- Transfer matching (TM1 to TM12) and its config section.
- Comparing Actual's balance with the bank's balance, and alerts (roadmap G5).
- A change to the behaviour of `src/ingest`, `src/config` or `src/store`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- § Balance check is already approved with 12 criteria, so the spec phase copies BC1 to BC12 and changes the SPEC only where T087 or
  T088 made a line out of date, for example "not in `src/config` yet". [U]
- The invariants and the property tests for `compareBalances` in § Invariants, and the examples B1 to B18, belong to this task. Those of
  transfer matching do not. [V] (read from the SPEC)
- BC1 lists the exports of the balance check alone. The later task for transfer matching may extend that list. [V] (read from the SPEC)
- The risk is money: the check adds and compares amounts. [U]
