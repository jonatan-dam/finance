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
From `src/check-command/SPEC.md` § Acceptance criteria, "Imports (T107)". Section names and example numbers are those of that SPEC.
The table under the criteria there names the approved tests that change.

Tests as in §Check command (T090), with synthetic import states in the store. The criteria of T090, T094, T095 and T102 still hold, as
amended here. "Every combination of the three options" includes every order. "U" is the state of that name in `src/ingest/SPEC.md`
§Synthetic examples: tried on two days, the last one 2026-03-10, and never imported.

- [ ] CP1 (amends CK1, CT1 and CG1) The module also imports the index file of `src/ingest`, and from it only `storedImportProgress` and
      types. `index.ts` exports no new name, `CheckCommandIo` has the same fields, every other import rule of CK1, CT1, CG1 and CE1 still
      holds, and there is no new dependency.
- [ ] CP2 (amends CK2 and CT2) The usage line is `finance check: usage: [--show-amounts] [--show-transfers] [--show-imports]`. Besides the
      `args` of CK2 and CT2, each of these gives 1, that line and nothing on `out`: `["--show-import"]`, `["--show-imports=1"]`,
      `["--show-imports", "--show-imports"]`, `["--show-imports", "x"]`,
      `["--show-amounts", "--show-transfers", "--show-imports", "--show-amounts"]` and `["--show-imports", <marker>]`, with the marker in no
      line. The result is the same with `stdoutIsTerminal` false and with `FINANCE_CONFIG` unset.
- [ ] CP3 With `stdoutIsTerminal` false, every combination of the three options that has `--show-imports` gives 1, only the terminal message
      with the first option in `args`, and nothing on `out`. This also holds with `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` unset, and with
      a `dataDir` that does not exist. With a valid config and secrets, no store file has been made.
- [ ] CP4 With no account in the config, `--show-imports` changes nothing: every combination of the three options gives the same lines and
      the same code as without it, also with `FINANCE_SECRETS_DIR` unset, and no store file is made.
- [ ] CP5 `importLine` gives exactly the line of §Output for `imported`, `never-imported`, `never-tried` and `error` with each code. The days
      0000-01-01 and 9999-12-31 are printed as they are. `triedOnOtherDay` true and false give the same line.
- [ ] CP6 With `--show-imports` in a terminal, a command prints one line for each configured account, in config order, directly after the lines
      of all accounts and their gaps and directly before that of the transfers. Each says what `storedImportProgress` gives for the
      stored data. Tested with each kind; for an account with and one without balance check settings; for one at a bank with the adapter `sb1`,
      with nothing stored and with U; and without a store file, where every account is `never tried`.
- [ ] CP7 `checkImport` gives the progress of the account asked for. It gives `error` with `stored-invalid` for a state that is not valid,
      and with `storage` when `state` of the repository gives `storage` or `not-found`, throws or rejects. It never rejects, and no
      result holds a marker in the text of the exception. In a command, a state that is not valid and one whose stored bytes are damaged
      give `error, stored-invalid` and `error, storage` in the import line of that account, and the import lines of the other accounts are as
      without the fault.
- [ ] CP8 (amends CK10, CT9 and CG7) With `--show-imports`, the code is 2 when an import is `error`, whatever the place of its account in the config, also
      when nothing else needs attention. `never tried`, `never imported` and an imported day of 2000-01-01, 2026-03-10 or 2099-12-31 leave the
      code as the rest gives it, 0 and 2. Without `--show-imports`, a state that is not valid of an account without balance check
      settings changes neither a line nor the code.
- [ ] CP9 For the same data with a gap in an account, a pair, an ambiguous group, a tax-card gap and an imported, a never imported and a never
      tried account, `--show-imports` only adds the lines of the imports, with every combination of the two other options. What CT8 and CG9
      say of those two also holds with `--show-imports`, and all combinations of the three options give the same exit code.
- [ ] CP10 (amends CK9, CT10 and CG8) With markers in `expiredConsent`, in `pausedUntil`, in the time of `lastAttempt` and in the days of `raws`,
      and with an `attempts` of six digits, no line holds one of them, with every combination of the three options. The imported days and those
      of the last attempt are different from every other day and not in the income year. Without `--show-imports`, no line on `out` holds one
      of them. With it, no line holds the last attempt's day of an account that is imported, and what CK9, CT10 and CG8 hide without
      `--show-amounts` or `--show-transfers` stays hidden.
- [ ] CP11 With `--show-imports` and with stdout as a pipe, a regular file and `/dev/null`, the repository's own `main.ts` gives K41: exit code
      1, nothing on stdout and only the terminal message on stderr; when the store path names no file, none has been made. In a copy that
      sets `isTTY` as in CE6, K37 gives its lines and exit code.
- [ ] CP12 The examples K36 to K45 pass as tests, and K10 with the usage line of CP2. Every fixture carries `"_synthetic": true` where it has a
      place for it.

The property tests of SPEC § Invariants that name the imports belong to this task too.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests, done; waits for the tests gate.
- **Done:** the tests of CP1 to CP12 and of the invariants that name the imports (commit "T107: hand-off tests"):
  - `src/check-command/check-command.exports.test.ts`: CP1 (one more index file, and only `storedImportProgress` from it).
  - `src/check-command/run.imports.refusals.test.ts`: CP2, CP3, CP4.
  - `src/check-command/output.imports.test.ts`: CP5 (`importLine`).
  - `src/check-command/import-progress.test.ts`: CP7 (`checkImport`).
  - `src/check-command/run.imports.test.ts`: CP6, CP7 in a command, CP8, CP9, CP10.
  - `src/check-command/entry.imports.test.ts`: CP11.
  - `src/check-command/run.examples.test.ts`: CP12 (K36 to K45, and K10 with the new usage line).
  - `src/check-command/run.imports.properties.test.ts`: the invariants, with every combination of the options.
  - `src/check-command/run.transfers.refusals.test.ts`: the usage line, and its title.

  Proof: 181 tests in 9 files pass with the throwaway implementation. Shown to fail: 118 on the stubs, 35 on 3 deliberate faults, 0 by the
  type check only. Not checked (names that existed before): 28. Slow (over 1 s): the first property test of
  `run.imports.properties.test.ts` (2.9 s); it has a time limit of its own.

  Approved tests and helpers changed only as the table of the SPEC lists. `index.ts` did not change; `types.ts` changed in two comments,
  to those of the SPEC. The internal functions have no stub: their files are not in this role's paths, so the tests load them when they run.
  Not tested: that the progress is read after the balances and the transfers and for one account at a time (step 7). It cannot be seen
  through `io`, so the review must look at it.
- **Next step:** the tests gate, then the plan phase.
- **Failing checks:** the tests of this task fail until it is implemented, as they must. `pnpm typecheck`, `pnpm fixtures:check` and
  `pnpm test:prove` pass.
- **Files changed:** the test files above, `tests/helpers/check-command.ts`, `tests/helpers/check-entry.ts`, `tests/helpers/check-imports.ts`
  (new), `fixtures/check-command/examples.json`, `src/check-command/types.ts`, `docs/STATUS.md`, this file.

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

Decided in the spec phase, without an interview:
- The lines of the imports are a block of their own, after the lines of all accounts and before that of the transfers. So the existing lines
  keep their order, the tax card stays last, and a long list of transfers does not separate the imports from the accounts. [U]
- An import that is `error` gives exit code 2, only with `--show-imports`. So a line that says `error` always goes with code 2. Without the
  option the state is not read for this, so output and code stay as they are. This loosens CK10 (the code came from the accounts, the
  transfers and the tax card only), and CT9 and CG7 in the same way; CP8 says so. [U]
- `src/reconcile/SPEC.md` § What runs the check states the exit codes required of this command, and had exceptions only for the transfers and
  the tax card. It now has one for the imports too, in the form of those of T095 and T102, and says that the option reads the import state.
  Nothing in the code or the tests of `src/reconcile` changes. This repairs S5 and S6 of the spec gate, round 1. [U]
- `never tried`, `never imported` and an old or future day never change the code: judging them is the work of the alert. [U]
- An account at a bank without a route is `never tried`, from what is stored. The command does not look at the route. [U]
- `triedOnOtherDay` is not shown: `src/alerts/SPEC.md` asks only for the day of the last attempt. [U]
- The codes are `stored-invalid` and `storage`; every other store error, a throw and a rejection are `storage`, as in `src/reconcile`. [V]
  (read from `src/reconcile/SPEC.md` § Reading the stored data)
- `checkImport` is internal, in a file of its own, because a rejection of the store cannot be brought about through `io`. [U]
- CK9, CT10 and CG8 forbade every day on stdout without the older options. CP10 lets the days of the imports through, only with
  `--show-imports`; everything else stays hidden. [U]
- CK1, CT1 and CG1 get one more allowed index file (CP1), and CK2 and CT2 a longer usage line (CP2). The new option needs both. [U]
- 12 criteria, so the task is not split. No ADR, new fact, config option or dependency is needed. [V]

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. `src/check-command/SPEC.md`
§ Check by hand has the steps in full. Generic results only: `ok`, or what went wrong. Never an amount, date, account, path or real value.

| Step | Date | Result |
|---|---|---|
| H9 with `--show-imports` in a terminal: one line for each account, before that of the transfers | | |
| H10 with `--show-imports` to a file and through a pipe: refused | | |
