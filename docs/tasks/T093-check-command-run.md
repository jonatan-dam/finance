---
id: T093
title: "Check command: run the balance check and print the result"
module: check-command
type: feature
risk: security
spec: src/check-command/SPEC.md#check-command
allow_deps: false
depends_on: [T089, T090]
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
Build the function behind the check command, as `src/check-command/SPEC.md` § Check command (T090) describes it. `runCheckCommand`
reads the config and the two store secrets, opens the store, calls `checkBalances` (T089) once and prints one line per configured
account, by default without amounts and dates. With `--show-amounts` in a terminal it also prints the days and the differences. It
gives an exit code. Everything from the process is injected, so the tests use a real store in a temporary directory and synthetic
data. This is the first follow-up task in § Out of scope there (CK1 to CK12).

Not in this task:
- The entry file, the script `finance:check` and how the command is started (T094). Until then nothing starts the function.
- The line of the transfers and `--show-transfers` (T095).
- Any change to the behaviour of `src/reconcile`, `src/store`, `src/config` or `src/secret-refs`.
- Comparing Actual's balance with the bank's balance (push command), and alerts (roadmap G5).

## Acceptance criteria (copied from the approved SPEC section)
From `src/check-command/SPEC.md` § Acceptance criteria, "Check command (T090)". Section names are those of that SPEC.

- [ ] CK1 `src/check-command/index.ts` exports exactly `runCheckCommand` and the type `CheckCommandIo`. A test that reads the
      module's source files (not its tests) finds only the imports that §Imports and disk allows, and `start.ts` is the only one
      that imports `src/secret-refs`. `package.json` has no new dependency. The test-writer adds `src/check-command/start.ts` to
      the list of importers in the approved test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included.
- [ ] CK2 Each of these `args` gives 1, the line `finance check: usage: [--show-amounts]` and nothing on `out`:
      `["--show-amount"]`, `["--show-amounts", "--show-amounts"]`, `["--show-amounts=1"]`, `[""]`, `["--show-transfers"]`,
      `["--show-amounts", "x"]` and an argument with a marker, which is in no line. The result is the same with
      `stdoutIsTerminal` false and with `FINANCE_CONFIG` unset.
- [ ] CK3 `["--show-amounts"]` with `stdoutIsTerminal` false gives 1, the terminal message of §Messages and nothing on `out`, also
      with `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` unset. With a valid config and secrets, no store file has been made. Without
      the option, `stdoutIsTerminal` true and false give the same lines and the same exit code.
- [ ] CK4 Each of these gives 1 with its message of §Messages and nothing on `out`: an unset `FINANCE_CONFIG`; a config that is not
      valid; an unset `FINANCE_SECRETS_DIR`; a secrets directory inside `repoDir`; a missing store path; a missing store key; a
      store key of 31 bytes; a wrong store key (`wrong-key`); a store file that is not a database (`open-failed`); one of a newer
      schema version (`schema-too-new`); and one of version 0 that has a table (`corrupt`). With two causes, the first one in
      §Order of a command is reported.
- [ ] CK5 With no account in the config, the command prints exactly `no account is configured`, writes nothing on `err` and gives 0,
      with and without `--show-amounts` in a terminal. This also holds with `FINANCE_SECRETS_DIR` unset, and no store file is made.
- [ ] CK6 A command changes no row of a store that holds import data, a consent, a pushed list and a scenario. Without a store file,
      one is made, each account with balance check settings has the line `unknown, too-few-balances`, and the code is 0. While
      another connection holds a transaction begun with `BEGIN IMMEDIATE` in which it has changed rows, the command gives the
      result of the data before that transaction.
- [ ] CK7 Without `--show-amounts`, `accountLines` gives exactly the one line of §Output for each `kind`, each `reason` of `unknown`,
      each `code` of `error`, and for 0, 1 and 2 gaps, with different values for the three counts. A command prints the lines for
      the results that `checkBalances` gives for the stored data, one per configured account and in config order.
- [ ] CK8 With `--show-amounts` in a terminal, the line of an account that was compared goes on with its days and difference, and the
      lines of its gaps follow directly, oldest first, before the next account, as in §Output. `accountLines` is tested with the
      differences 0, 5, −5, 123456, −12000 and ±`Number.MAX_SAFE_INTEGER` øre, which give `0.00`, `0.05`, `-0.05`, `1234.56`,
      `-120.00` and `±90071992547409.91` (the positive one without a sign), and with a confirmed and a not confirmed gap. The lines
      of `unknown` and `error` are the same as without the option.
- [ ] CK9 Every line of `out` and `err` has a form of §Output or §Messages. With distinctive markers in the balances' amounts and
      types, the records' amounts, ids and descriptions, the nicknames, the institution, the secrets, the arguments and every path
      but that of the config file, no line holds a marker, with and without `--show-amounts`. Without the option, and
      with differences of at least five digits in øre, no line on `out` holds a day or a difference of a result, in øre or in
      kroner.
- [ ] CK10 `needsAttention` is true for `mismatch` and for each `code` of `error`, and false for `equal`, `unconfirmed` and each
      `reason` of `unknown`. A command gives 2 when one account needs attention, whatever its place in the config, and else 0. The
      code is the same with and without `--show-amounts`.
- [ ] CK11 The command resolves with 0, 1 or 2 and never rejects. When `out` and `err` throw on every line, the code is the same as
      when they do not, and `out` has been called for every line. When reading `io.args` or `io.env` throws, the result is 1 with
      `unexpected error` and nothing on `out`, and the text of the exception is in no line. After every command that opened the
      store, the process has no open file at the store's path.
- [ ] CK12 The examples K1 to K12 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

The property tests of SPEC § Invariants belong to this task too.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, done
- **Done:** the SPEC of T090 compared with the merged code that the command joins; CK4 extended with two kinds of store error; the
  criteria copied here; references to this task updated. Commit: `T093: hand-off spec`.
- **Next step:** the spec gate, then the tests phase. It adds `src/check-command/start.ts` to the approved test of SR1 (CK1).
- **Failing checks:** none known; only documents changed, and `pnpm check` was not run by hand.
- **Files changed:** `src/check-command/SPEC.md`, `src/secret-refs/CLAUDE.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The SPEC section is approved (T090) and has 12 criteria. The spec phase only takes them over, and changes the SPEC only where a gap
  shows against the merged code of the parts that the command joins. [U]
- The risk is security: the function handles the store key, and its output is about financial data. [U]
- No new dependency, outside host, listening port, fact or config option. [V] (read from the SPEC)
- The approved test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`) lists its importers by file name. The test-writer adds
  `src/check-command/start.ts`, title included, as CK1 says; the implementer changes no test. [V] (read from the SPEC)
- The start repeats parts of the start of the import command. One shared file is left out, as in the earlier commands. [U]

Decided in the spec phase, without an interview:
- The rules and examples of the SPEC were compared with the merged code of `src/reconcile`, `src/store`, `src/secret-refs`,
  `src/config` and `src/core`. One gap was found and filled; no criterion was removed or loosened, and there are still 12, so the
  task is not split. [V] (read from the code)
- The gap: `StoreOpenError` has four kinds, but CK4 named causes for `wrong-key` and `open-failed` only. It now also has
  `schema-too-new` and `corrupt`. Their extra fields (versions, reason) are not printed, as § Messages already says. [U]
- A check beside an open write transaction gives the data before it: the store opens an up-to-date file and reads it without
  writing [V] (read from the code); that SQLite allows the read is still [L], and was not tried in this session. CK6 tests it.
- For the reviews: no criterion covers the store key overwritten with zeros or an exception from closing the store, because `io`
  cannot bring them about. Both reviews must read them in the code, as for T080. [U]
- For the tests phase: `output.ts` is internal, so its test may have to load it at run time, as in T080. The half of CK1 about
  `package.json` is covered by B15, as for the earlier commands. [L]
- No new fact, config option, dependency or ADR. [V] (read from the SPEC)
