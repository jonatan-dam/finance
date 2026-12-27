---
id: T108
title: "Alerts: the alert for an import that fails or stops"
module: alerts
type: feature
risk: security
spec: src/alerts/SPEC.md#import-alerts
allow_deps: false
depends_on: [T104, T105, T106, T107]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The app can decide whether the import of an account is an alert: when it fails, or when it brings no new data for more days than the user of
the app allows. This builds § Import that fails or stops of `src/alerts/SPEC.md` (IA1 to IA10, approved in T103): the pure function
`importAlerts` with the types `ImportProgress` and `AccountImport`. Its result goes to `planAlerts` (T098) like the other three. Its input
has the form of what `storedImportProgress` of `src/ingest` gives (T105), and its text names the option `--show-imports` of the check
command (T107).

Not in this task:
- Calling the function: the alert command reads the store and the config, and has its own follow-up tasks.
- A change to `consentAlerts`, `balanceAlerts`, `taxCardAlerts` or `planAlerts`, or to `src/ingest`, `src/config` or `src/check-command`.
- Remembering the keys in the store (T109), and sending a message.
- An alert for one failed fetch, or for an account of which only the balance fails.

## Acceptance criteria (copied from the approved SPEC section)
One approved test file changes: `src/alerts/alert-conditions.exports.test.ts` lists every export of the module, so its lists and their
wording get `importAlerts`, `ImportProgress` and `AccountImport`. No other approved test changes.

- [ ] IA1 `src/alerts/index.ts` exports the function `importAlerts` and the types `ImportProgress` and `AccountImport` next to the other names
      of this module. The code of the section imports, apart from the module's own files, only types from `src/core/index.ts`. The rest
      of AL1 still holds.
- [ ] IA2 With `consentEnd` null, and with `now` at or after `consentEnd`, an account gives nothing in `due` or `over`, for each kind of
      progress. One millisecond before the end, rules 3 to 8 apply.
- [ ] IA3 `imported` gives the alert and no `over` when the age of `to` is `maxAgeDays` + 1 or more, or −(`maxAgeDays` + 1) or less. For
      every age from −`maxAgeDays` to `maxAgeDays`, it gives no alert and exactly the key of the account in `over`.
- [ ] IA4 The age counts calendar days in `timezone`: the result changes at midnight there, also in a week in which the clock changes in
      either direction and across 29 February, and it differs between two time zones where their calendar days differ.
- [ ] IA5 `never-tried` gives the alert. `never-imported` gives it when `triedOnOtherDay` is true, whatever `lastTried` is, or when
      `lastTried` is too far away in either direction; else it gives neither an alert nor `over`.
- [ ] IA6 `stored-invalid` gives the alert and no `over`. An `"unreadable"` consent gives, for each kind of progress, the same result as a
      consent that has not ended.
- [ ] IA7 The key and the text are exactly those of §Import that fails or stops, the same for every cause. No account id, day or number of
      the input is in the text. `due` and `over` follow the order of the accounts.
- [ ] IA8 With `planAlerts`: an import that stays stopped is planned once, also when its cause changes. After a run in which it is over it
      is planned again. Several stopped accounts give one line, and all their keys are in `keysIfSent`.
- [ ] IA9 Each wrong input of "Wrong input" throws `RangeError`, also for an account without a consent, and for `maxAgeDays`, `timezone` and
      `now` also without any account. The message does not hold the value. The days 0000-01-01 and 9999-12-31 do not throw.
- [ ] IA10 The examples I1 to I24 and Q1 to Q6 give the results shown.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done; waits for the tests gate.
- **Done:** the types `ImportProgress` and `AccountImport`, a stub of `importAlerts` that throws, and the tests (commit "T108: hand-off
  tests"):
  - `src/alerts/import-alerts.test.ts`: IA2 to IA8, the examples of IA10 (I1 to I24, Q1 to Q6), and of IA1 what the code of `importAlerts`
    imports; also that it logs nothing and does not read the clock.
  - `src/alerts/import-alerts.input.test.ts`: IA9, with the first and the last accepted value of each argument.
  - `src/alerts/import-alerts.properties.test.ts`: the six invariants of "Import that fails or stops", the whole table of rules (IA2 to IA7)
    and planning again (IA8).
  - `src/alerts/alert-conditions.exports.test.ts` (approved before): IA1, only its lists and their wording got the new names.
  - `tests/helpers/import-alerts.ts` and `fixtures/alerts/import-alert-examples.json`: builders and the examples.
- Proof: 135 tests in 4 files pass with the throwaway implementation. Shown to fail: 128 on the stubs, 2 on 33 deliberate faults, 5 by the
  type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** after the tests gate, the plan phase. The implementation replaces the stub in `src/alerts/index.ts`, with its two
  `eslint` comments, by a re-export like the others.
- **Failing checks:** `pnpm test`: the tests of `importAlerts` fail on the stub, as intended. Types, lint and `fixtures:check` pass.
- **Files changed:** `src/alerts/index.ts`, `src/alerts/types.ts`, `src/alerts/alert-conditions.exports.test.ts`,
  `src/alerts/import-alerts.test.ts`, `src/alerts/import-alerts.input.test.ts`, `src/alerts/import-alerts.properties.test.ts`,
  `tests/helpers/import-alerts.ts`, `fixtures/alerts/import-alert-examples.json`, `docs/tasks/T108-alerts-import-stopped.md`,
  `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The SPEC section is approved and complete, with 10 criteria, so the spec phase only copies them and corrects lines that are out of date. [U]
- Lines that are out of date: `src/alerts/SPEC.md` § Purpose (nothing is built yet), § Config options and § Out of scope (the config option is
  called new and a follow-up task; T106 added it), and the lines of `src/ingest/SPEC.md` and `src/import-command/SPEC.md` that call this alert
  not built yet. [V] (read there)
- One approved test file changes: `src/alerts/alert-conditions.exports.test.ts` lists every export of the module, so it gets the new function
  and the two types. [V] (read there) No other approved test needs a change. [L]
- The code of the section imports only types from `src/core/index.ts`, and never `src/ingest`: the module declares `ImportProgress` itself.
  [V] (read in the SPEC section)
- The risk is security: a message leaves the machine, so neither the text nor an error may hold an account id or a day. No amount is touched.
  [U]
- The spec run was unattended, so there was no interview. The section was compared with the code: `StoredImportProgress` of `src/ingest` has
  exactly the first three kinds of `ImportProgress`, and `pnpm finance:check` takes `--show-imports` and prints a line for each kind and for
  `stored-invalid`. No rule, criterion or example changed. [V] (read there)
- `src/config/SPEC.md` § Import age also called `importAlerts` a follow-up task, so that line is corrected too. No code or test of
  `src/config` changes. [V] (read there)
- Years below 100 are accepted for `to` and `lastTried` (IA9), and `Date.UTC` reads those as 1900 and later. The code and the tests need
  another way to number such days. [L]
- An empty account id is not a wrong input: the section does not list it. The tests do not need a case for it. [U]
- The message of an error must hold the name of the wrong argument: `maxAgeDays`, `timezone` or `now`. For a value of an account, the name of
  its field, `progress` (for a day) or `accounts` will do, because the SPEC does not say which of them is "the argument". [L]
- IA1 is checked in the file that declares `importAlerts` and in every file of the module that it uses: from outside the module, these may
  import only types of `src/core/index.ts`. [L]
- The tests use each account id once in a list. The SPEC does not say what two entries with the same id mean. [U]
- 10 acceptance criteria (IA1 to IA10), so the task is not split. No new fact, config option or ADR is needed. [L]
