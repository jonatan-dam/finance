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
- [ ] TX1 `src/tax-command/index.ts` exports the function `runTaxCommand` and the type `TaxCommandIo`, and nothing else. The module's files import and use only what § Imports and disk names, and only `start.ts` imports `src/secret-refs`.
- [ ] TX2 Refusals: each row of § Messages but the last gives its exact lines on `err`, nothing on `out`, and 1. With several causes the first in the order of § Order of a command is reported, and nothing of a later step is read. Every argument list but `[]` and `["--show-amounts"]` is
      refused, a repeated option and an empty argument included, and no argument is in the output.
- [ ] TX3 Store: with a configured loan it is opened once, also when `tax.expected_interest_ore` is set or `tax.projection` is null, and it is closed before the promise resolves, also after an exception. Every row of a filled store is the same before and after. Without a loan the command works
      without secrets and without a store file, makes none, and does not read `now`.
- [ ] TX4 Wiring: `TaxCommandResult` is made from the values that the functions of § Order of a command give for the same config, data and store, with the year `tax.income_year` and the calendar day of `now()` in `sync.timezone` (E3, and a moment whose day differs between UTC and that zone). `now` is read
      once, after the last read of the store.
- [ ] TX5 Tables: each case of § Withholding tables gives its exact line, and in every case but `read` the withholding is unknown and the lines of the tax are the same as with `read`. With a percentage card there is no such line, and a file in `store.tables_dir` is not read.
- [ ] TX6 Without the option, `resultLines` gives the lines of § Output in the stated order, for both kinds of tax, withholding and difference, each label and null, both values of `interest.from`, and the three cases of `fromLoans`. The lines are the same for a difference above 0, below 0 and 0.
- [ ] TX7 With `--show-amounts` the lines are those of TX6 with exactly the stated additions: the total, 12 steps, 12 months, the difference with its words for above 0, below 0 and 0, the interest, the share, and each input with its value, source and day, also when amount or day is null.
- [ ] TX8 Reasons: each kind of `ProjectionUnknown` and of `WithholdingError` gives its exact text, without and with amounts.
- [ ] TX9 Loans: every loan has its line, in the order of the config. Each kind of `LoanInterestReason` gives its exact text, without and with amounts, and several reasons of a loan are all shown, in order. A loan without a share is named as such, whether its interest is known or not.
- [ ] TX10 Exit codes and failures: `needsAttention` is true exactly when a line says `error`, and then the code is 2, else 0. A throwing `now`, a throwing `out` or `err`, and an entered amount so large that `projectTax` throws end as § Failures says. The promise never rejects.
- [ ] TX11 Privacy: with markers in the config (nickname, lender, detection rule, account id, directory), the store, the secrets and the environment, no marker is in any line of any result. Without the option no line holds an amount, a day, a share, a table number or the fact id of a loan's rate.
- [ ] TX12 E1 to E8 give the stated lines and codes, and property tests (fast-check) check every invariant below.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** § Tax command with TX1 to TX12 and E1 to E8, the rules file of the module, and the matching lines in three other modules. No code and no new fact. Commit "T211: hand-off spec".
- **Repair after round 1 (S8):** "Decisions and assumptions" now names SR1 of `src/secret-refs/SPEC.md` as loosened, with the reason. No SPEC changed in this session. Second commit "T211: hand-off spec".
- **Next step:** the spec gate, round 2. Then the follow-up tasks of `src/tax-command/SPEC.md` § Out of scope; the first waits for `projectTax` and for the loan interest of a year.
- **Failing checks:** none known; no test or check was run, because only documents changed.
- **Files changed:** `src/tax-command/SPEC.md`, `src/tax-command/CLAUDE.md`, `src/tax/SPEC.md`, `src/tax/CLAUDE.md`, `src/loan-interest/SPEC.md`, `src/loan-interest/CLAUDE.md`, `src/secret-refs/SPEC.md`, `src/secret-refs/CLAUDE.md`, `docs/STATUS.md`, this file.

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

Decided in the spec phase (unattended, so each is the recommended option):

- The store is opened exactly when a loan is configured, also when `tax.expected_interest_ore` is set or `tax.projection` is null. Without a loan the command needs no secret. A store that cannot be opened is a refusal, as in the other commands. [U]
- This differs from the proposal above: files of `data/` that cannot be loaded are a refusal with code 1, not 2, because nothing can be shown then, and the loan command does the same with its facts. Code 2 is given exactly when a result is shown in which a line says `error`. [U]
- Tables that are not configured, not pinned or not downloaded are `none` (code 0); a file that is there but cannot be used is `error` (code 2). [U]
- Without the option the output has the income year and the sources. `src/tax/SPEC.md` § Privacy of the projection allows sources, and they name the year and sometimes the zone rate. The table number, the share and the fact id of a loan's rate are shown only with amounts. [U]
- The command computes nothing: the entered interest and the sum over the loans stand next to each other, without their difference. [U]
- The reasons of a loan follow the draft in `src/loan-interest/SPEC.md`. That file now says that its next spec task also changes this one when they change. [U]
- 12 acceptance criteria, so no further split. The entry file and the runbook are tasks of their own. [U]
- The examples were worked out by hand from Q1 and X1; no code has run them. [U]
- **Approved criteria that were changed or loosened, each with its reason.** There is one. SR1 in `src/secret-refs/SPEC.md`, loosened: `src/tax-command/start.ts` is added to the non-test files that may import `src/secret-refs`. Reason: with a
  configured loan the command opens the store for the loan interest, and for that it must resolve `store.path_ref` and `store.key_ref`, as the loan command does. What keeps it narrow: it is the only file of the module that may (TX1), the secrets are
  opened only when a loan is configured (TX3), no secret is in the output (TX11), and the rest of SR1 is unchanged. How secrets are stored does not change. The amendment of SR1 follows those for the earlier commands, and the approved test of SR1
  changes only in the task that builds `runTaxCommand`, where the test-writer adds the file to its list. [U]
- The change in `src/tax/SPEC.md` § Out of scope loosens no criterion: it replaces the follow-up line for this spec with a reference to it. What that line left open is decided above: the name, and what is printed without amounts. [U]
