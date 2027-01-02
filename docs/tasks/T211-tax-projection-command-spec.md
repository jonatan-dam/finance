---
id: T211
title: "Tax command: show the projection of the year's tax and withholding (spec)"
module: tax-command
type: spec-only
risk: money
spec: src/tax-command/SPEC.md#tax-command
allow_deps: false
depends_on: [T208, T210]
paths: []
created: 2027-01-02
source: roadmap G11
---
## Goal
Create `src/tax-command/SPEC.md` and `src/tax-command/CLAUDE.md` for the command with which the user of the app sees the projected tax of the income year, the projected withholding and the difference, always as an estimate. It reads the config,
the facts, the stored loan interest (T210) and the downloaded withholding tables, calls `projectTax` (`src/tax/SPEC.md` § Projection) once, prints the result and gives an exit code. Roadmap G11 asks that the result is shown as an
estimate. It is the follow-up "Command that shows the tax projection" in `src/tax/SPEC.md` § Out of scope, which wants a command of its own, because the exit code of the check command is about the import and the balances. No code.

In scope:
- **The function behind the command**, with everything from the process injected: the order of a start, the arguments, each refusal with its fixed line, the exit codes, and what happens with an exception.
- **The withholding tables.** They are read with `loadWithholdingTables` only when the tax card in the config is a table card. What the command says when `store.tables_dir` is not set, when the file is not there and when it is not valid. An
  unknown withholding never hides a known tax.
- **Output without an option**: kinds, reasons, loan ids, sources, labels and what is not covered, but no amount and no day. By `src/tax/SPEC.md` § Privacy of the projection.
- **Output with amounts**, only at a terminal and on request, as in the check command: which steps of the tax, which months of the withholding, the difference with its direction in words, and each input with its source and its day, so
  that an old amount can be seen.
- **Estimate.** Every form of the output says that it is an estimate, names its lowest label, and lists what the projection leaves out. Unknown is never shown as 0, and the output gives no advice about the tax card.
- **The interest**: which one counts, and the sum over the loans next to an entered amount (`interest.fromLoans`). Why a loan is `unknown` or has no share, and the way out.
- Each reason of `ProjectionUnknown` and each kind of `WithholdingError`, with its words.
- Privacy, invariants, and synthetic examples with the exact lines. At most 12 acceptance criteria for the function.
- § Out of scope with a `Follow-up task:` line for each later piece, in the order in which they must be built: the function, the entry file with its script and the check by hand, and the runbook.
- Small matching changes in other specs and `CLAUDE.md` files, only where they list who may import a module or what is still to be built.

Not in this task:
- Code, and any change to `projectTax`, to the interest of T210, or to the check command and its line of the tax card.
- The steps of the entry file. A follow-up task writes that section, as for the backup command (T120).
- Downloading the tables: that is `pnpm finance:tables` (T159, T208).
- A page, an alert, storing a result, and comparing with what has been withheld so far or with the tax return.
- New config fields, and entering the amounts anywhere but in the config.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The name of the module is `tax-command`, and the proposed script is `pnpm finance:tax`. [U]
- The command only reads: no bank, no Actual server, no network, no open port, and nothing is written to the store. [U]
- It needs the secrets of the store for the loan interest, as the loan command does. Whether it opens the store when `tax.expected_interest_ore` is set, or when there is no loan, is decided in the spec phase. Proposed: with a loan it always
  does, because `src/tax/SPEC.md` gives the sum over the loans in both cases, so that the two amounts can stand next to each other. [U]
- Proposed exit codes: 0 when a result was shown, also an unknown one, and whatever its size; 1 when the command was refused; 2 when stored data or the files of `data/` could not be read. [U]
- The command can be specified before `projectTax` is built, because `src/tax/SPEC.md` fixes its types. Its code waits for `projectTax`, which waits for four facts that are still [?]: `tax.yearly_tax.standard_deduction_rule`,
  `.ordinary_income_rule`, `.national_insurance_rule` and `.bracket_tax_rule`. [V] (read in `data/facts.json` on 2027-01-02) If a fact changes § Projection, the specs are compared again before the code. [U]
- Withholding facts and pinned tables exist for 2026 only. [V] (read in `data/facts.json` on 2027-01-02) For another year the withholding is unknown with its reason, and the tax can still be known. The command says this and shows no number in
  its place. [U]
- The risk is money: the command shows tax and wages of the user of the app. [U]
- No new dependency, outside host or port, and no new way to store a secret is expected. If a decision of the owner is needed, the spec phase stops with an `OWNER:` line. [U]
