---
id: T192
title: "Alert command: find, send and remember the alerts"
module: alert-command
type: feature
risk: security
spec: src/alert-command/SPEC.md#alert-command
allow_deps: false
depends_on: [T163, T191]
paths: []
created: 2027-01-01
source: roadmap G5
---
## Goal
Build the function behind the alert command, as `src/alert-command/SPEC.md` § Alert command (T191) describes it. It reads the config, the secrets and the store, calls the rules of `src/alerts` for the consents, the balances,
the tax card and the imports, gives one message with the new alerts to `sendAlertMail` (T163), and saves the keys with `sentAlerts` of the store (T109). It gives an exit code. Everything from the process is injected, so
the tests use a real store in a temporary directory, an invented mail server and synthetic data.

Not in this task:
- The entry file, its script and how the command is started (T193). Until then nothing starts the function.
- Any change to the behaviour of `src/alerts`, `src/reconcile`, `src/tax`, `src/ingest`, `src/consent-command`, `src/store`, `src/config` or `src/secret-refs`.
- A part that T191 puts behind its own anchor because 12 criteria were not enough.
- A message to a real mail server, also in a test.

## Acceptance criteria (copied from the approved SPEC section)
From `src/alert-command/SPEC.md` § Acceptance criteria, Alert command, which also says how the tests are set up. The full rules are in its § Alert command, and X1 to X16 in its
§ Synthetic examples. One approved test file changes, `src/secret-refs/secret-refs.boundaries.test.ts`, as AC1 says.

- [ ] AC1 `src/alert-command/index.ts` exports exactly `runAlertCommand` and the type `AlertCommandIo`, with the fields of §Alert command. A test
      that reads the module's source files (not its tests) finds only the imports, and from each module only the values, that §Imports and disk
      allows, and no use of `process`, a timer, `fetch` or `new Date()` without an argument. `start.ts` is the only file that imports
      `src/secret-refs`. `package.json` has no new dependency. The test-writer adds `src/alert-command/start.ts` to the list of importers in the
      approved test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included; no other approved test changes.
- [ ] AC2 Each of these `args` gives 1, only `the command takes no arguments` on `err` and nothing on `out`: `["--show-amounts"]`, `[""]`,
      `["--help"]` and an argument with a marker, which is in no line. The result is the same with `FINANCE_CONFIG` unset.
- [ ] AC3 Each of these gives 1 with its message of §Messages and nothing on `out`: an unset `FINANCE_CONFIG`; a config that is not valid; a config
      without `alerts.mail_server`, also when no alert is due; an unset `FINANCE_SECRETS_DIR`; a secrets directory inside `repoDir`; a missing store
      path, store key and mail password; a store key of 31 bytes; an empty mail password; and the store errors `wrong-key`, `open-failed`,
      `schema-too-new` and `corrupt`. With two causes, the first one in §Order of a command is reported, tested for each pair of neighbours. `now`,
      `connect` and `randomBytes` are not called, and no cause of steps 1 to 4 makes a store file. A `dataDir` that does not exist changes nothing.
- [ ] AC4 For stored data with a consent that ends soon, a confirmed gap, an account whose check fails, a tax-card gap above the threshold and an
      account whose import has stopped, one message is sent, with the fixed subject and the texts of `src/alerts/SPEC.md` in the order consents,
      balances, tax card, imports. Each setting of §Config options that a rule gets is the one that counts: changing it alone adds or removes that
      alert. Consents are read for every configured bank, also for one without an account, and each account gets the end of its own bank's consent.
- [ ] AC5 A consent that gives `storage` or `stored-invalid`, and one whose call rejects, gives the line of its bank and code 2, and no consent alert
      for that bank. An account of it with an old imported day still gives "import stopped". An import progress that gives `storage`, or whose call
      rejects, gives the line of its account and code 2, its key stays in the list, and the account gives no "import stopped"; with
      `stored-invalid` it gives that alert, no line, and no code 2. The alerts of all other banks and accounts are sent and saved as without the
      fault.
- [ ] AC6 When `dataDir` does not exist, has no `facts.json` or has a tax file that is not valid, the command writes the line of step 10, sends and
      saves the other alerts, sends none for the tax card and gives 2. A key of a tax-card gap that was in the list stays. An `unknown` gap, tested
      with each interest amount null and with an unknown rate, gives no line, no alert and leaves the code as the rest gives it.
- [ ] AC7 When the list of sent keys cannot be read (a damaged row, a call that rejects), the command writes only `the list of sent alerts cannot be
      read`, writes nothing on `out` and gives 2, also when alerts are due. `connect` and `now` are not called, no consent, import or balance is read,
      and the row stays as it is.
- [ ] AC8 When `now` throws, or gives an invalid `Date` or a day after the year 9999, the command gives 1 with the message of the clock as its last
      line and nothing on `out`. Nothing is sent, and no row of the store changes, also when a condition is over. This also holds without a bank and
      without an account. `now` is called once in every command that reaches step 11, and never in another one.
- [ ] AC9 When there is a message, `send` is called once, with exactly the message of `planAlerts`, the host, port, user and sender of
      `alerts.mail_server`, `alerts.to`, the password of the secret, the `Date` that `now` gave, and functions that call `connect` and `randomBytes` of
      `io`. Without a message neither `send` nor `connect` is called. Each `MailFailure`, a call that rejects and one that throws give the line of
      step 13, `alerts: not sent` and 2, and `send` is not called again.
- [ ] AC10 After `sent` the list holds exactly `keysIfSent`; after `failed`, after a call that rejects and without a message exactly `keysIfNotSent`,
      also when a condition is over. The revision goes up by one when the list changed and stays when it did not; then `save` is not called. A `save`
      that meets another revision (another list was saved during the sending, and one in `now` without a message), that gives `storage` or that
      rejects gives its line of step 14 and 2, with the line on `out` that the message gave, and the stored row stays as it is.
- [ ] AC11 The command resolves with 0, 1 or 2 and never rejects, and every line has a form of §Output or §Messages. With markers in the arguments,
      the secrets, every path but that of the config file, the addresses, the host, the user, the nicknames, the institutions, the consent ids, the
      amounts, the records, the keys in the list, the answers of the mail server and the text of every exception, no line holds a marker, for each
      result of AC2 to AC10. When `out` and `err` throw on every line, the code and the stored list are the same as when they do not. When
      reading `io.args`, `io.env` or `io.dataDir` throws, the result is 1 with `unexpected error`. After every command that opened the store, the
      process has no open file at the store's path.
- [ ] AC12 A command changes no row of a store with data in every table, except that of the sent keys. Without a store file one is made, and the
      result is that of a store without data. With `banks` and `accounts` both `[]`, an alert for the tax card is still sent and saved. The examples
      X1 to X16 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; ready for the reviews and the merge gate.
- **Done in the implement phase:** all 6 steps of the plan, without deviation in the code. Commits: "T192: lines and start of the alert command", "T192: read, decide, send and save
  the alerts". No test, helper, fixture, SPEC, `CLAUDE.md` or `package.json` was changed.
- **Done in the plan phase:** `docs/tasks/T192-plan.md`, 6 steps, no open questions. Commit: "T192: hand-off plan".
- **Done in the tests phase:** stubs of `index.ts` and `types.ts`, and the tests below. Commit: "T192: tests for the alert command". In `src/alert-command/`:
  - `alert-command.exports.test.ts`: AC1 (exports, types, imports and the values used, no process, timer, `fetch` or clock).
  - `run.refusals.test.ts`: AC2 and AC3 (every refusal, each pair of neighbours, no store file, no directory `data`).
  - `run.alerts.test.ts`: AC4 (all rules in one message, order of the steps, each setting, own bank's consent), AC5, AC6.
  - `run.sending.test.ts`: AC7 (list not readable), AC8 (clock), AC9 (sending, every `MailFailure`), AC10 (what is saved).
  - `run.output.test.ts`: AC11 (lines that throw, fields of `io` that throw) and AC12 (data in every table, no store file, no bank).
  - `run.examples.test.ts`: AC12, X1 to X16, from `fixtures/alert-command/examples.json`.
  - `run.properties.test.ts`: the invariants.
  - `tests/helpers/alert-command.ts` checks after every run of every file: forms of the lines, no marker, other rows unchanged, at most one clock call and one connection; and after each
    full command that the store is closed (AC11).
  - `src/secret-refs/secret-refs.boundaries.test.ts`: the importer `src/alert-command/start.ts` added, title included, as AC1 says.
- Proof: 215 tests in 8 files pass with the throwaway implementation. Shown to fail: 205 on the stubs, 4 on 30 deliberate faults, 1 by the type check only. Not checked (names that
  existed before): 5. Slow (over 1 s): none.
- **Not covered by a test:** that `package.json` has no new dependency (no change in `src/` could make it fail; B15 pins the dependencies); that an exception from closing the store is
  ignored (`io` cannot bring it about); that the store key is overwritten (the SPEC leaves it to the review).
- **Next step:** the reviews. Both read `start.ts` (the key is overwritten in `finally`) and `command.ts` (an exception from closing is ignored), which no test covers.
- **Failing checks:** in the AI sandbox only. `pnpm check` was run in parts. All tests of this task pass. Of the whole suite (19797 tests in three shards) 9 fail, all in B11 and B14 of
  `src/actual-sync`, as the plan foresaw; this task does not touch that module. `pnpm format:check` stops on `.mcp.json`, an empty placeholder of the sandbox; Biome passes on the
  folders `src`, `tests`, `scripts`, `config`, `data`, `fixtures` and `docs`. Types, lint, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` pass.
  The whole `pnpm check` has to be run once outside the sandbox.
- **Files changed in the implement phase:** in `src/alert-command/`: `output.ts`, `limits.ts`, `start.ts`, `read.ts`, `run.ts`, `command.ts`, `index.ts`; `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The spec phase takes the criteria from the section of T191 and does not write new rules, unless that section has a gap. [U]
- The risk is security: the function handles the store key and the mail password, and decides what leaves the machine. [U]
- The approved test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`) lists the files that may import `src/secret-refs`. The test-writer adds the file of this module that T191 names, title included, as T093 did for
  the check command. [L]
- No new dependency, outside host or config option. [V] (read in `src/alerts/SPEC.md` § What runs the alerts and § Sending by e-mail)

Decided in the spec phase, without an interview (unattended run):
- The section of T191 was compared with the code that it uses (exports, result types, stored forms, sending, example values). One gap was closed: § Imports and disk now names the
  values taken from `src/core` (none, only types), `src/config`, `src/store` and `src/secret-refs`, because AC1 tests them. They are those that the start of the check command uses. [U]
- The criteria AC1 to AC12 are copied unchanged, and there are 12 of them, so the task is not split. [U]
- The approved tests that list who may import a module were searched: only the one of SR1 has to change, as AC1 says. [V] (read in this repository)
- The open questions of the SPEC need no answer before the tests: each has a rule that the criteria already follow. [U]
- No new fact, config option or ADR. [V] (read in this repository)

Decided in the tests phase (unattended run):
- `runAlerts` is not part of the public API, so it has no stub. The tests load `src/alert-command/run.ts` when they run, and the helper holds a copy of the type `AlertRun`, as the tests of
  `src/check-command/output.ts` do. The type check therefore does not compare the two; a test checks that `run.ts` exports both names. [U]
- AC9: the server given to `send` may hold more fields than host, port, user and sender, because `src/alerts` says that the object of the config fits as it is. [U]
- AC1 is checked without the entry file `main.ts`, which T193 specifies. [U]

Decided in the plan phase (unattended run):
- The files follow the split of `src/check-command`, with one more file for the reading (`read.ts`). [U]
- Any refusal by `consentAlerts` or `importAlerts` counts as a wrong clock, because their other inputs are checked before and the text of an exception is never used. [L]
- An exception from reading `dataDir` or from `loadData` is `unexpected error`; only a result that is not `ok` gives the line about `data/`. [U]
