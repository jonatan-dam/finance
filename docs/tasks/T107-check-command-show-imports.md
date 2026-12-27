---
id: T107
title: "Check command: show how far each account is imported"
module: check-command
type: feature
risk: security
spec: src/check-command/SPEC.md#check-command
allow_deps: false
depends_on: [T102, T105]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
With the new option `--show-imports`, `pnpm finance:check` also shows how far the import of each configured account has come: the imported
day; or that it was never imported, with the day of the last attempt; or that it was never tried; or the error code. The command gets this
from the function of `src/ingest` that T105 adds. `src/alerts/SPEC.md` § Import that fails or stops, "What the check command must offer"
(T103), gives the requirements. The text of the later alert sends the user of the app to this option, so it must exist first. The spec
phase adds the option, the lines, the messages and the effect on the exit code to `src/check-command/SPEC.md` first.

Not in this task:
- The alert for an import that fails or stops, which is the next follow-up task in `src/alerts/SPEC.md` § Out of scope.
- Judging the import: the command reads no consent, no clock and not `alerts.import_max_age_days` (T106).
- Any change to `src/ingest`, to the import command or to what is stored.
- What the options `--show-amounts` and `--show-transfers` do, and the lines of the balances, the transfers and the tax card.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The name of the option, what it shows for each account, and that it is refused when stdout is not a terminal come from
  `src/alerts/SPEC.md` § Import that fails or stops. [V] (read there)
- The option is independent of the two others and can be given together with them. Without it the output stays as it is. [U]
- The other options never change the exit code. The spec phase decides whether an import state that cannot be read or is not valid does,
  and what the line of an account at a bank without a route says; it has no stored state. [U]
- `src/check-command` may not import `src/ingest` today. The spec phase adds this to § Imports and disk and to the module's `CLAUDE.md`: only
  the function of T105 and types, from the index file. That is no new dependency. [U]
- The spec phase names the approved tests that change, such as those for the usage line and for the imports of the module. [U]
- The risk is security, as in T095: the command reads the store and prints days, and no other stored text may be printed. No amount is
  touched. [U]

## Before first use
- With a test store and synthetic data, start `pnpm finance:check --show-imports` in a terminal and compare its lines with the SPEC. Then
  start the command with stdout to a file: it must refuse, and the file must stay empty. The spec phase adds the exact steps to
  `src/check-command/SPEC.md` § Check by hand.
