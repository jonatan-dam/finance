---
id: T114
title: "Push command: show how Actual's balance compares with the bank's"
module: push-command
type: feature
risk: money
spec: src/push-command/SPEC.md#balance-in-actual
allow_deps: false
depends_on: [T084, T101, T111, T113]
paths: []
created: 2026-12-27
source: roadmap G6
---
## Goal
After a push of stored records, `pnpm finance:push` prints one line for each mapped account that says whether Actual's cleared balance fits
the bank's stored balance: equal, mismatch, unconfirmed, unknown with a reason, or error with a code. A mismatch or an error gives exit code
2. The new argument `--show-amounts` adds the day and the difference, and is refused when standard output is not a terminal.
`src/push-command/SPEC.md` § Balance in Actual (T111) has the approved rules, lines and examples D11 to D21. This is the second
`Follow-up task:` line of § Out of scope there, and it builds on the functions of `src/reconcile` from T113.

The spec phase makes the changes that "What this changes" in that section lists for the command's part, in the other sections of the SPEC and
in `src/push-command/CLAUDE.md`. BA8 to BA12 are the acceptance criteria of this task, with the same ids and the same meaning.

Not in this task:
- The comparison itself and the reading of the stored balances (T113), and any change to their rules.
- Comparing in a preview, with `--records` or without a push.
- Showing a balance itself, naming the cause of a difference, and proposing or writing a correction in Actual.
- Storing the result, and an alert for it.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Only the approved tests and helpers in the table of "What this changes" may change, each only as far as that section asks. The tests phase
  does this; the implementer changes no test. [V: read 2026-12-27]
- In the third round of CH4 (T101) the push gives 2 in place of 0, as that section says. [V: read 2026-12-27]
- No new config option, fact, dependency or change to stored data is needed. [V: read 2026-12-27 in the approved section]

## Before first use
- H15 and H16 of `src/push-command/SPEC.md` § Balance in Actual, "Check by hand of the comparison", after H14 and with the same test store and
  invented budget. The user of the app does them, and the results go in this file.
