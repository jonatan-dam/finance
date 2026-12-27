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
From `src/check-command/SPEC.md` § Acceptance criteria, "Transfers (T095)". Section names and example numbers are those of that SPEC.
The table under the criteria there names the approved tests that change.

Tests as in §Check command (T090), with synthetic records in the store. CK3 to CK12 and CE1 to CE12 still hold, CK9 and CK10 as
amended by CT10 and CT9, with the line of the transfers after the lines of the accounts. "With the section" means that the config has `reconcile`.

- [ ] CT1 (amends CK1) `src/check-command` imports from `src/reconcile` only `checkBalances`, `findTransfers` and types. `index.ts`
      exports no new name, `CheckCommandIo` has the same fields, and every other import rule of CK1 and CE1 still holds.
- [ ] CT2 (amends CK2) The usage line is `finance check: usage: [--show-amounts] [--show-transfers]`. Besides the `args` of CK2, each
      of these gives 1, that line and nothing on `out`: `["--show-transfer"]`, `["--show-transfers=1"]`,
      `["--show-transfers", "--show-transfers"]`, `["--show-transfers", "x"]`,
      `["--show-amounts", "--show-transfers", "--show-amounts"]` and `["--show-transfers", <marker>]`, with the marker in no line. The
      result is the same with `stdoutIsTerminal` false and with `FINANCE_CONFIG` unset.
- [ ] CT3 With `stdoutIsTerminal` false, `["--show-transfers"]` gives 1, only the terminal message with `--show-transfers`, and
      nothing on `out`. With both options the message names the first one in `args`, in both orders. This also holds with
      `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` unset. With a valid config and secrets, no store file has been made.
- [ ] CT4 With no account in the config, the command prints exactly `no account is configured` and gives 0, with
      `--show-transfers` and with both options in a terminal, also with `FINANCE_SECRETS_DIR` unset. No store file is made.
- [ ] CT5 `transferLines` without `showTransfers` gives exactly the one line of §Output for `matched` with different numbers of pairs
      and groups, 0 of each included, for `not-configured`, and for `error` with each code. With `showTransfers` it gives the same
      line first. For `not-configured`, `error` and `matched` with two empty lists nothing follows.
- [ ] CT6 With `showTransfers`, the lines of two pairs and of two groups, one with three and one with four records, follow as in
      §Output: pairs first, each list in the order of the result, and the groups counted from 1. The amounts 5, 123456 and
      `Number.MAX_SAFE_INTEGER` øre of a pair give `0.05`, `1234.56` and `90071992547409.91`, never with a sign. A record in a group
      with −12000 øre gives `-120.00`.
- [ ] CT7 A command prints the line of the transfers once, after the lines of all accounts and their gaps, for the result that
      `findTransfers` gives for the stored data: with the section, without it, and with an account whose records cannot be read
      (`storage` and `stored-invalid`). `stdoutIsTerminal` true and false give the same lines when there is no option.
- [ ] CT8 For the same stored data with a gap, a pair and an ambiguous group, all combinations of the two options in a terminal, both
      orders included, give the same exit code. `--show-amounts` changes only the lines of the accounts and adds those of the gaps.
      `--show-transfers` only adds the lines of the pairs and groups at the end.
- [ ] CT9 (amends CK10) The code is 2 when the transfers are `error`, also when no account is `mismatch` or `error`, with and
      without the options. `not-configured`, `matched` with pairs, and `matched` with ambiguous groups leave the code as the accounts give it, 0
      and 2.
- [ ] CT10 (amends CK9) With distinctive markers in the ids, descriptions, source fields and `rawRef`s of the records in a pair, in a group and
      without a partner, and in the nicknames, no line holds a marker, with every combination of the options. The booking dates and
      amounts are different from every day and difference of the balance check, with at least five digits in øre. Without
      `--show-transfers`, no line on `out` holds a booking date or an amount of a record, in øre or in kroner. With it, no line holds
      those of a record that is in no pair and no group.
- [ ] CT11 With `--show-transfers` and with stdout as a pipe, a regular file and `/dev/null`, the repository's own `main.ts` gives K22:
      exit code 1, nothing on stdout and only the terminal message on stderr; when the store path names no file, none has been made.
      In a copy that sets `isTTY` as in CE6, K20 gives its lines and exit code. The examples K18 to K25 pass as tests, and every
      fixture carries `"_synthetic": true` where it has a place for it.

The property tests of SPEC § Invariants that name `--show-transfers` or the transfers belong to this task too.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done. All tests are written and proven; ready for the tests gate.
- **Done:** the tests of CT1 to CT11 and of the invariants, and the changes in the table "Approved tests that this part changes".
  Commit: `T095: hand-off tests`. New tests, by file in `src/check-command/`:
  - `check-command.exports.test.ts`: CT1.
  - `output.transfers.test.ts`: CT5 and CT6.
  - `run.transfers.refusals.test.ts`: CT2, CT3 and CT4.
  - `run.transfers.test.ts`: CT7, CT8, CT9 and CT10.
  - `run.transfers.properties.test.ts`: the invariants that name `--show-transfers` or the transfers.
  - `entry.transfers.test.ts`: CT11 with the entry file (K19, K20, K22).
  - `run.examples.test.ts`: CT11, the examples K18 to K25, which are in `fixtures/check-command/examples.json`.
- **Corrected in the last session:** the first property test of `run.transfers.properties.test.ts` required a kind of case that its
  generator never made (two ambiguous groups). Its amounts went up to `Number.MAX_SAFE_INTEGER`, above what `src/ingest/SPEC.md`
  § Amounts lets an import store, so about half of the stores with the section were `stored-invalid`. Now the amounts end at that
  limit, and there are more records and more often two accounts. No check in the test was changed or removed.
- **Proof:** 240 tests in 9 files pass with the throwaway implementation. Shown to fail: 148 on the stubs, 4 on 16 deliberate
  faults, 0 by the type check only. Not checked (names that existed before): 88. Slow (over 1 s): the first property test of
  `run.transfers.properties.test.ts` (3.4 s), which has a time limit of its own (120 s).
- **Next step:** the tests gate, then the plan phase.
- **Failing checks:** `pnpm test` fails until the implement phase, as intended. In the sandbox `pnpm format:check` gives 2 errors, both
  about `.mcp.json`, a placeholder of the sandbox that is not in the repository. `pnpm typecheck` and `pnpm fixtures:check` pass.
- **Files changed:** the test files above, `run.refusals.test.ts`, `run.results.test.ts` and `types.ts` (two comments, as in the SPEC)
  in `src/check-command/`; `tests/helpers/check-command.ts`, `tests/helpers/check-entry.ts`, `tests/helpers/check-transfers.ts` (new);
  `fixtures/check-command/examples.json`, `fixtures/check-command/entry-examples.json`; `docs/STATUS.md`, this file.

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

Decided in the spec phase, without an interview:
- `--show-amounts` and `--show-transfers` are allowed together, in any order, each at most once and independent of the other. [U]
- Without a terminal the message names the option; with both, the first one in the arguments. So the message of `--show-amounts` stays
  as it is. [U]
- A config without accounts still gives only the line `no account is configured`, without opening a store. [U]
- An amount is printed with `toDecimalString` of `src/core` and `kr`, as for the balance check. A pair has one amount, that of the
  side that receives, so without a sign. A record in an ambiguous group has its own amount with its sign, because the group has both
  directions. [U]
- One line per pair, and one line per record of an ambiguous group with the number of the group. These lines do not start with an
  account id and a colon, so they cannot be taken for the line of an account. [U]
- Without the section `reconcile`, every command prints `transfers: not-configured`: it says that nothing was looked for. [U]
- `findTransfers` runs after `checkBalances`, whatever that gave. An import in between does no harm. [V] (read from
  `src/reconcile/SPEC.md` § Reading the stored records)
- `transferLines` is internal in `output.ts`, like `accountLines`, so that amounts and codes can be tested without a store. [U]
- The examples K1 to K17 keep their meaning: their config has no section `reconcile`, so only their last line is new. [V] (read from
  `fixtures/config/valid.json` and `tests/helpers/check-command.ts`)
- K18 to K25 can go in `examples.json` but not in `entry-examples.json`, because an approved test checks the exact list there. [U]
- No limit on the number of lines. A limit to a period stays out of scope. [U]
- The two new checks by hand are H6 and H7, with their results in this file, so that the merged task file of T094 does not change. [U]
- 11 criteria, so the task is not split. No ADR, fact or config option is needed. [V]

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. `src/check-command/SPEC.md`
§ Check by hand has the steps in full, with what to expect: after H1 to H5 (task file of T094), with the same test store and
synthetic data. Generic results only: `ok`, or what went wrong. Never an amount, date, account, path or real value.

| Step | Date | Result |
|---|---|---|
| H6 with `--show-transfers` in a terminal: the pairs and ambiguous groups follow | | |
| H7 with `--show-transfers` to a file and through a pipe: refused | | |
