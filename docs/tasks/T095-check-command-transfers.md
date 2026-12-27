---
id: T095
title: "Check command: show the transfers between the user's own accounts"
module: check-command
type: feature
risk: security
spec: src/check-command/SPEC.md#check-command
allow_deps: false
depends_on: [T092, T093, T094]
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
`pnpm finance:check` also shows the transfers between the user's own accounts. After the balance check the command calls
`findTransfers` (T092) once and prints one line with the kind and the number of pairs and of ambiguous groups, without amounts and
dates. With `--show-transfers` in a terminal it also prints each pair and each ambiguous group. `src/reconcile/SPEC.md` § What shows
the pairs gives the requirements. This is the third follow-up task in `src/check-command/SPEC.md` § Out of scope, whose spec phase
adds the line, the option and the exit codes to that SPEC first.

Not in this task:
- Any change to the rules or the results of the matching or of the balance check (`src/reconcile`).
- Creating or linking transfers in Actual, storing pairs, and letting the user of the app confirm or reject one.
- Naming records without a partner, and limiting the output to a period.
- The push command's balance comparison, and alerts (roadmap G5), which do not read the transfers.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The spec phase writes at most 12 criteria of its own for this part. It names the approved tests of T093 and T094 that change, such
  as the usage message, `["--show-transfers"]` in CK2 and the lines of a complete run; the test-writer changes only those. [V] (read
  from `src/check-command/SPEC.md` § Out of scope)
- It also updates the texts that call this part still to be built, in `src/check-command` and `src/reconcile`, and the import rule of
  `src/check-command`, which then also allows `findTransfers`. [U]
- The risk is security: the command handles the store key, and the pairs are financial data. [U]
- No new dependency, outside host, listening port, fact or config option. The setting exists (T091). [V] (read from the specs)

Already fixed by the approved SPEC of `src/reconcile`, to keep:
- The line of the transfers has no amount and no date. For `error` it has the account's id and the code.
- `--show-transfers` is refused when stdout is not a terminal. A pair shows both account ids, both booking dates and the amount; an
  ambiguous group shows account id, booking date and amount of every record. A record's `id` or text is never printed.
- `error` gives exit code 2, also when every account is `equal`. `not-configured` and ambiguous groups do not change the exit code.

For the spec phase to settle, with the proposed answer:
- `--show-amounts` and `--show-transfers` together. Proposed: allowed in any order, each at most once and independent of the other. [U]
- A config without accounts. Proposed: still only the line `no account is configured`, without opening a store. [U]
- How an amount is printed. Proposed: with `toDecimalString` of `src/core` and `kr`, as for the balance check; one amount per pair,
  without a sign. [U]

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. With a test store of synthetic data,
run the command with `--show-transfers` in a terminal and look at the pairs. The spec phase adds the step to the check by hand of
T094. Generic results only: never an amount, date, account or real value.
