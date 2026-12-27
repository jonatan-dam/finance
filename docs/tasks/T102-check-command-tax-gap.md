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
From `src/check-command/SPEC.md` § Acceptance criteria, "Tax card (T102)". Section names and example numbers are those of that SPEC.
The table under the criteria there names the approved tests that change.

Tests as in §Check command (T090). `dataDir` is a directory with synthetic facts and tax files, unless a criterion says otherwise.
The criteria of T090, T094 and T095 still hold with the line of the tax card as the last line on `out`, and as amended here. "Nothing on
`out`" in them stays as it is. "A copy" of T094 now also has a directory `data`.

- [ ] CG1 (amends CK1, CT1 and CE12) `CheckCommandIo` has the field `dataDir` of §Check command and no other new one, and `main.ts` gives
      exactly these fields. The module also imports the index files of `src/facts` and `src/tax`: from the first only `loadData` and
      types, from the second only `taxCardGap` and types. `index.ts` exports no new name, every other import rule of CK1, CT1 and CE1
      still holds, and there is no new dependency.
- [ ] CG2 `taxCardLine` without `showAmounts` gives exactly `tax card: gap computed` for a gap above 0, below 0 and of 0,
      `tax card: unknown, <reason>` for each of the five reasons, without the source, and `tax card: error, data-not-loaded`.
- [ ] CG3 `taxCardLine` with `showAmounts` gives the lines of §Output. The gaps 5, −5, 0, 123456 and ±`Number.MAX_SAFE_INTEGER` øre give
      `0.05`, `-0.05`, `0.00`, `1234.56` and `±90071992547409.91` (the positive one without a sign). Above 0 the line ends with
      `, too much is withheld`, below 0 with `, too little is withheld`, and at 0 with ` kr in yearly tax`, also when the two interest
      amounts differ. `unknown-value` goes on with its source; the other reasons and `error` have the same line as without the option.
- [ ] CG4 A command prints the line of the tax card once, as the last line, with every combination of the two options, also after pairs and
      ambiguous groups. It says what `taxCardGap` gives for the loaded data and the config's `tax`: for a gap in both directions, with
      `finnmark_zone` true and false and different rates, and for each reason of `unknown`.
- [ ] CG5 (amends CK5 and CT4) With no account in the config, the command prints exactly `no account is configured` and the line of the
      tax card, with every combination of the options in a terminal, also with `FINANCE_SECRETS_DIR` unset. The code is 0 for a gap and
      for `unknown`, and 2 when `data/` cannot be loaded. No store file is made.
- [ ] CG6 `data/` cannot be loaded when `dataDir` does not exist, has no `facts.json`, has no directory `tax`, or has a tax file that is
      not JSON or not valid. Each gives `tax card: error, data-not-loaded` and code 2, with and without interest amounts in the config.
      The other lines are the same as with good data. With markers in the path and in the wrong file, no line holds one.
- [ ] CG7 (amends CK10 and CT9) The code is 2 when the tax card is `error`, also when nothing else needs attention. A gap in either
      direction, one of 0, one larger than `alerts.tax_card_gap_ore`, and `unknown` with each reason leave the code as the accounts and
      the transfers give it, 0 and 2.
- [ ] CG8 (amends CK9 and CT10) With interest amounts and a gap of at least five digits in øre, all different from each other and from every other
      amount, no line without `--show-amounts` holds one of them, in øre or in kroner, or the income year, a source, `too much` or
      `too little`; also with `--show-transfers` alone. With `--show-amounts`, no line holds the table number, the holiday pay rate or
      the threshold `alerts.tax_card_gap_ore` of the config.
- [ ] CG9 (amends CT8) For the same data with a gap in an account, a pair, an ambiguous group and a tax-card gap, `--show-amounts` changes
      only the lines of the accounts and that of the tax card and adds those of the gaps. `--show-transfers` only adds the lines of the
      pairs and groups, directly after the line of the transfers. All combinations give the same exit code.
- [ ] CG10 With a `dataDir` that does not exist, each refusal of CK2, CK3, CK4 and CT3 still gives 1, only its own message and nothing on
      `out`. When reading `io.dataDir` throws, the result is 1 with `unexpected error` and nothing on `out`. A command changes no file in
      `dataDir`.
- [ ] CG11 `main.ts` gives as `dataDir` the directory `data` of its own repository, also when it is started from another working directory:
      a copy whose `data` is the synthetic data gives K26 through a pipe, and K27 when it sets `isTTY` as in CE6. A copy without `data`
      gives K32. The repository's own `main.ts` gives K1 with its last line `tax card: unknown, no-card-interest`.
- [ ] CG12 The examples K26 to K35 pass as tests, and K1 to K25 with the line of the tax card. Every fixture carries
      `"_synthetic": true` where it has a place for it. No expected amount comes from the real files in `data/`.

The property tests of SPEC § Invariants that name the tax card belong to this task too.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase in progress, partial: the turn budget ran out. Nothing is proven yet, and `.scratch/` does not exist.
- **Done** (`T102: hand-off tests`; written and type-checked, but no test was run):
  - Stub: `dataDir` in `src/check-command/types.ts`, optional only so that `main.ts` still compiles. A test in the exports file requires the
    field (CG1), so the "?" must go in the implement phase. `output.ts` gets no stub; its tests load it at run time, as in T093 and T095.
  - `tests/helpers/check-tax-card.ts` (new): the synthetic directory `data` of a setup (`dataDirOf`, `putData`, `missingDataDir`,
    `filesIn`), `BROKEN_DATA` with `DATA_MARK` (CG6), the config edits `interestOf`, `zoneOf`, `incomeYearOf`, and the setup of the
    examples (`taxEditsOf`, `exampleDataDir`).
  - `tests/helpers/check-command.ts`: `command` checks the last line, its form, the exit code and that no file of `data` changes. New:
    `NO_CARD_INTEREST`, `DATA_NOT_LOADED`, `taxCardOf`, `shownTaxCardOf`, `readTaxCard`, `withoutTransfers`, and `dataDir` in `Over`.
  - `tests/helpers/check-entry.ts`: `copyCheck` takes `data`, and `ready` gives `data` for it.
  - Fixtures: the last line in K1 to K25, and K26 to K35.
  - `check-command.exports.test.ts` (CG1), the list of fields in `entry.stand-in.test.ts` (CG1), `push-command.chain.test.ts` (last line).
- **Next step**, in this order:
  1. Approved tests, by the table in the SPEC: `run.refusals.test.ts` and `run.transfers.refusals.test.ts` (last line without an account,
     titles that say "one line", 4 lines become 5), `run.results.test.ts` and `run.transfers.test.ts` (last line; 10, 13 and 10 lines
     become 11, 14 and 11; the title of CT8 that says "at the end"), `run.transfers.properties.test.ts` (`cut` becomes
     `withoutTransfers`; the lengths become 5, 7, 6, 8, 8), `run.examples.test.ts` (K26 to K35 in the list, `taxEditsOf`,
     `exampleDataDir` as `dataDir`).
  2. CG10: the refusals with `missingDataDir`, added to the two refusal files, where the lists of causes are. They pass on the stubs, so
     they need a fault.
  3. New files: `output.tax-card.test.ts` (CG2, CG3), `run.tax-card.test.ts` (CG4, CG5, CG7, CG8, CG9), `run.tax-card.data.test.ts` (CG6,
     and CG10: `io.dataDir` that throws, with and without an account, and unchanged files), `entry.tax-card.test.ts` (CG11, with `dataDir`
     of a stand-in), `run.tax-card.properties.test.ts` (the invariants that name the tax card).
  4. `.scratch/`, `pnpm test:prove`, `pnpm typecheck`, `pnpm fixtures:check`, and the list of test files with the `Proof:` line here.
- **Failing checks:** `pnpm test` was not run; the tests of `src/check-command` and the chain test must fail until the line of the tax card
  exists. `pnpm typecheck`, `pnpm fixtures:check`, and lint and format of the changed directories pass.
- **Files changed:** `src/check-command/types.ts`, `src/check-command/check-command.exports.test.ts`,
  `src/check-command/entry.stand-in.test.ts`, `src/push-command/push-command.chain.test.ts`, `tests/helpers/check-tax-card.ts`,
  `tests/helpers/check-command.ts`, `tests/helpers/check-entry.ts`, `fixtures/check-command/examples.json`,
  `fixtures/check-command/entry-examples.json`, `docs/STATUS.md`, this file.

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. `src/check-command/SPEC.md`
§ Check by hand has the step in full. Generic results only: `ok`, or what went wrong. Never an amount, date, account, path or real value.

| Step | Date | Result |
|---|---|---|
| H8 the line of the tax card, without and with `--show-amounts` in a terminal, with invented interest amounts | | |

## Decisions and assumptions (with labels)
- The risk is money, because the command prints amounts of interest and tax. [U]

Decided in the spec phase, without an interview:
- The five proposals at the end of this section are taken over. [U]
- `CheckCommandIo` gets a field `dataDir`, as in the planner page, so that tests can use synthetic tax files. [U]
- Every gap, 0 included, is `tax card: gap computed` without the option: the plain word `gap` would be misleading for 0. [U]
- The source of an unknown value is shown only with `--show-amounts`, because it names the income year and the zone. [U]
- `data/` is always loaded, also without interest amounts in the config, so a broken installation always gives exit code 2. It is looked
  at only after every refusal is ruled out. [U]
- The error is `data-not-loaded` without details; `pnpm facts:due` names the problems. [V] (read from `src/facts/SPEC.md` § facts:due)
- 12 criteria, so the task is not split. No ADR, new fact, config option or dependency is needed. [V]

Decided in the tests phase:
- `dataDir` is optional in the interface stub only, because the type check must pass while `main.ts` does not give it yet. The type test
  compares `Required<CheckCommandIo>`, and a test that reads the source refuses an optional field. [U]
- An example names its files of `data/` with the key `public_data`: what differs from the synthetic data, or `missing`. [U]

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
