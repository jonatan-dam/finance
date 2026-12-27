---
id: T102
title: "Check command: show the tax-card gap"
module: check-command
type: feature
risk: money
spec: src/check-command/SPEC.md#check-command
allow_deps: false
depends_on: [T095, T100]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
`pnpm finance:check` also shows the gap between the interest that the tax card counts on and the interest that the user of the app expects.
The command calls `taxCardGap` (T100) once and names the kind of the result, and for `unknown` its reason, without an amount. The amounts
are printed only with `--show-amounts` in a terminal. `src/tax/SPEC.md` § What uses the gap gives the requirements, and the text of the
later alert sends the user of the app to this output (`src/alerts/SPEC.md` § Tax-card gap). The spec phase adds the lines, the reading of
`data/`, the messages and the exit codes to `src/check-command/SPEC.md` first.

Not in this task:
- The alert for the gap (T104), and the threshold `alerts.tax_card_gap_ore`: the command shows the gap and does not judge it.
- Any change to the rules or the results of `src/tax`, `src/facts` or `src/reconcile`, and a new or changed tax value.
- The lines of the accounts and of the transfers, and what the two options do with them.
- The runbook `docs/runbooks/tax-card-check.md`: it has its own `Follow-up task:` line in `src/tax/SPEC.md` § Out of scope.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The risk is money, because the command prints amounts of interest and tax. [U]

Read from the specs and the code, to keep:
- The command reads no fact today, and `CheckCommandIo` has no path to `data/`. `loadData(dataDir)` of `src/facts` loads the facts and the tax
  files together. The planner page already gets such a path as `dataDir`. [V]
- With no account in the config, the command prints `no account is configured` and ends before it reads a secret. The tax card does not
  depend on an account, so the spec decides what is printed then. [V]
- `src/check-command/SPEC.md` § Imports and disk and `src/check-command/CLAUDE.md` name the modules that may be imported, and say that the
  command reads no fact. Both need `src/facts` and `src/tax`. [V]
- `taxCardGap` throws `RangeError` only for amounts that `src/config` already refuses. [V]
- Approved tests fix the lines, the imports and the last line of a complete command. The spec has to list the ones that change, as it did
  for T095. [V]

Proposed for the spec phase:
- One line for the tax card after the line and the details of the transfers, so the existing lines keep their order. [U]
- Without `--show-amounts`, a gap is named without its size or direction. With it, the line also has the year, the two interest amounts and
  the gap in yearly tax, and says whether too much or too little is withheld. [U]
- `unknown` and a gap of any size do not change the exit code, as in `src/alerts/SPEC.md` § Tax-card gap for the alert command. [U]
- When `data/` cannot be loaded, the accounts and the transfers are still shown, the line of the tax card says that it could not be read,
  and the exit code is 2. The text holds no path. [U]
- When no account is configured, the line of the tax card is still printed. No secret is read and no store is opened then. [U]
