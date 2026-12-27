---
id: T113
title: "Reconcile: compare Actual's cleared balance with the bank's stored balance"
module: reconcile
type: feature
risk: money
spec: src/reconcile/SPEC.md#balance-in-actual
allow_deps: false
depends_on: [T089, T111]
paths: []
created: 2026-12-27
source: roadmap G6
---
## Goal
`src/reconcile` can compare the cleared balance that a push read back from Actual with the newest usable stored balance of the bank, for one
account. It gets the seven types and the three functions `compareWithActual`, `readStoredBalances` and `checkActualBalance` of
`src/push-command/SPEC.md` § Balance in Actual (T111), which has the approved signatures, rules, faults, invariants and the examples J1 to
J20. They reuse the rules of the balance check for a usable balance, the sign and the tolerance (`src/reconcile/SPEC.md` § Balance check,
T089). This is the first of the two `Follow-up task:` lines in `src/push-command/SPEC.md` § Out of scope; nothing calls the functions yet.

The spec phase adds a short section § Balance in Actual, with the anchor `balance-in-actual`, to `src/reconcile/SPEC.md`. It says what the
module offers and refers to the approved section for the rules, without writing them a second time or changing them. BA1 to BA7 are the
acceptance criteria of this task, with the same ids and the same meaning.

Not in this task:
- The push command's part: the lines, the exit code and `--show-amounts` (BA8 to BA12, the second follow-up line).
- Any change to the rules, results or exports of the balance check and of the transfer matching.
- An import from `src/actual-sync`: Actual's balance comes in as an amount.
- Writing or correcting anything in Actual or in the store, storing the result, and an alert for it.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The approved rules stay in `src/push-command/SPEC.md`, and `src/reconcile/SPEC.md` refers to them, because one rule in two places can
  drift apart. [U]
- Exactly one check in an approved test may change, its title included: the list of exports in `src/reconcile/balance-check.exports.test.ts`,
  as § Balance in Actual, "What this changes", says. [V: read 2026-12-27]
- No new config option, fact, dependency or change to stored data is needed. [V: read 2026-12-27 in the approved section]
- Where the specs and the module's `CLAUDE.md` say that this part is not built yet, only the words about `src/reconcile` change; the command's
  part stays "not built yet" until its own task. [U]
