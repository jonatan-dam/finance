---
id: T145
title: "Backup command: name the loan balances and investment entries after a restore"
module: backup-command
type: feature
risk: security
spec: src/backup-command/SPEC.md#restore-command
allow_deps: false
depends_on: [T121, T122, T128, T137]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
After a restore, the command tells the user of the app that what was entered by hand since the backup is gone: balances of loans, and investment entries. A withdrawal or a correction made since then is
gone too, so the older entry counts again. `src/store/SPEC.md` § Out of scope (T128 and T137) asks for a line about each and says that one task can add both; the line about loans is needed before
the loan command is used (`src/loan-command/SPEC.md` § Out of scope). The spec phase first changes § Output of a restore in `src/backup-command/SPEC.md`, which today has exactly 12 fixed lines, and
then the criteria, examples and other sections there that depend on that text. It also marks the follow-up lines about this in the specs of the store and the loan command as done.

In scope:
- The two new lines in the list of what the restored store does not know, in the same style as the others: fixed text, always printed, also when the store holds no such entries.
- The approved tests, helpers and fixtures that hold the fixed output. The SPEC names each one that changes, and the test-writer changes them.

Not in this task:
- Looking into the store to see which lines apply, or counting entries.
- Naming a command in the output that does not exist yet, such as the one that enters balances.
- Any change to the order of a restore, its messages, exit codes and keys, or to the backup itself.
- Any change to the behaviour of `src/store`, `src/loans` or `src/investments`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Both lines are in one task, although the investment entries belong to roadmap G12: both change the same fixed output and the same tests, and the SPEC of the store allows it [U].
- The next steps after a restore stay as they are. Entering the missing entries again is named in the two lines, without a command [U].
