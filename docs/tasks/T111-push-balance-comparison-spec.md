---
id: T111
title: "Push command: compare Actual's balance with the bank's balance (spec)"
module: push-command
type: spec-only
risk: money
spec: src/push-command/SPEC.md#push-command
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G6
---
## Goal
Specify how a push of stored records compares the balance that it reads back from Actual with the bank's stored balance, and how it
reports the result for each account. `src/reconcile/SPEC.md` § Out of scope has this as a `Follow-up task:` line that asks for a spec
of its own. The balance check of `src/reconcile` reads only stored records, so it cannot see a transfer that counts twice in Actual or
an entry that is also part of the starting balance (`src/actual-sync/SPEC.md` § Open questions). This comparison can. No code.

In scope:
- A section in `src/push-command/SPEC.md` with the signatures, rules, output lines, effect on the exit code, failures, invariants,
  synthetic examples and at most 12 acceptance criteria.
- Which module holds the pure comparison and which one reads the stored balance, within the import rules of the modules.
- Which stored balance is used, and what is done with booked records that the store got after that balance. The rules that
  `src/reconcile/SPEC.md` § Balance check has for a usable balance, the sign of a debt, pending items and the tolerance are reused,
  not written a second time.
- Which part of `ActualBalance` is compared, what a wrong or missing starting balance looks like, and what entries typed in by hand,
  `kept` entries and an outcome other than `done` mean for the result. Also what `--preview` and `--records` do.
- When the result is unknown: it is always named as such, never as equal.
- § Out of scope, with a `Follow-up task:` line for each later piece of code, in the order in which they must be built.
- Small matching changes in `src/reconcile/SPEC.md`, `src/actual-sync/SPEC.md`, `src/check-command/SPEC.md` and `CLAUDE.md` files, only
  where they call this comparison a follow-up task or list who may import a module.

Not in this task:
- Code, tests, and any change to the rules or results of the balance check.
- Writing or correcting a balance or an entry in Actual, and proposing a correction (ADR 0014).
- Storing Actual's balance or the result, and an alert for it (roadmap G5).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- A spec of its own comes first, as for the balance check (T085) and the check command (T090), because the line in
  `src/reconcile/SPEC.md` asks for it. The code follows in later tasks. [V: read 2026-12-27]
- ADR 0014 already says that Actual's balance is read back for reconcile, so this changes no accepted decision. If the spec phase finds
  that it does, that is a question for the owner. [L]
- Output for a log holds no amount and no day, as in the push and check commands. An option that shows the difference is refused when
  stdout is not a terminal. [U]
- No new config option is expected: the settings of the balance check are enough. [U]
- What a bank's balance type includes stays unknown until the settings say it (fact `enable_banking.balance_semantics`) [?]. An account
  without those settings gives an unknown result. [U]
