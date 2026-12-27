---
id: T103
title: "Alerts: account whose import fails or brings no new data for too long (spec)"
module: alerts
type: spec-only
risk: security
spec: src/alerts/SPEC.md#import-alerts
allow_deps: false
depends_on: [T088, T098]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
Add a section § Import that fails or stops to `src/alerts/SPEC.md`, with the anchor `import-alerts`. The app warns the user of the app about
an account whose import fails, or that gets no new data for too long. Roadmap G5 asks for it, while § Out of scope of that SPEC still lists
alerts for failed imports as not planned. The section uses the form of § Alert conditions (T096, built in T098): a pure function that gives
`AlertConditions`, so `planAlerts` needs no change. It reads what the import already stores for each account. No code.

In scope:
- What counts as an import that fails, and what counts as no new data for too long: the stored values that show it, the limits, and the
  result for an account that was never imported, has no consent, is paused, or belongs to a bank without a route.
- The types and the pure function, with the key that names one condition, when a condition is over, the fixed texts and the wrong input. At
  most 12 acceptance criteria, with invariants and synthetic examples.
- What `src/ingest` must offer for it, as a requirement in `src/alerts/SPEC.md`. A follow-up task of the module `ingest` specifies and builds
  that.
- The config option for the number of days. The spec describes it, and a follow-up task of the module `config` adds it.
- What the alert command does with it, next to § What runs the alerts.
- § Purpose, § Config options, § Out of scope and § Open questions, `src/alerts/CLAUDE.md`, and the lines in other specs that say that nobody
  reports a failed import. Each piece of later work gets its own `Follow-up task:` line, in the order in which the pieces must be built.

Not in this task:
- Code.
- A change to the rules of an import, to the stored fetch state or to the exit codes of the import command.
- § Alert conditions and § Tax-card gap: their rules, keys and texts stay as they are.
- How an alert is sent. That stays an open question for the owner.
- Alerts for stored events and for problems of a push, and an alert when the scheduler does not start the alert command itself.

## Acceptance criteria (copied from the approved SPEC section)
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
- **Phase and state:** merge gate: status written as merged
- **Done:** § Import that fails or stops of `src/alerts/SPEC.md` (IA1 to IA10, invariants, I1 to I24, Q1 to Q6, config option, later work, open
  questions), with what `src/ingest`, the check command and the alert command must do for it; `src/alerts/CLAUDE.md`; one line each in
  the specs of `ingest` and `import-command`. Commit: `T103: hand-off spec`.
- **Next step:** the spec gate. After the merge, tasks for the four `Follow-up task:` lines about the import in `src/alerts/SPEC.md` § Out of
  scope, in their order: ingest, config, check command, alerts.
- **Failing checks:** none (`pnpm check:fast`: types pass, no test is affected; `pnpm public:check` passes). `pnpm check` was not run.
- **Files changed:** `src/alerts/SPEC.md`, `src/alerts/CLAUDE.md`, `src/ingest/SPEC.md`, `src/import-command/SPEC.md`, `docs/STATUS.md`, this
  file.

## Decisions and assumptions (with labels)
- Spec first, because no approved SPEC describes this alert. The parts in `ingest`, `config` and `alerts` get tasks after the approval. [U]
- The risk is security, as in T096: the message leaves the machine later, so what its text can hold matters. [U]

Read from the specs, to keep:
- Other modules get stored records through `storedRecords` and the imported day through `storedImportedTo`, and no other part of the fetch
  state (`src/ingest/SPEC.md` § Imported day). `src/alerts` must not import `src/ingest`. [V]
- `importedTo` is the latest `window.to` of an imported transactions response. It also moves on when the bank answers without any new
  transaction, and it stays when a fetch or an import of the transactions fails, or when nothing runs. A null does not say why. [V]
- The state keeps the last attempt, the numbers of the stored raw responses and the pointers to responses that are not imported yet. The
  outcome of a run is only printed. When both parts of a fetch fail, only the attempt is saved, unless the bank also gave a rate limit or
  an expired consent (`src/ingest/SPEC.md` § Order of a run). [V]
- An ended consent also stops the import, and `consentAlerts` already reports it. [V]
- An account at a bank without a route has no state at all, and the import command names it in every run. [V]

Decided in the spec phase, without an interview:
- The proposals below are used, with the refinements that follow. [U]
- There is one condition per account, whatever the cause is. A stored response that cannot be imported is covered by the number of days,
  because the imported day then stays. [U]
- The state keeps no day of a first attempt. So an account that was tried but never imported gives an alert once there were attempts on
  two different days, or when its only day is too long ago. `attempts` above `countThatDay` shows the first. [V] (read in
  `src/ingest/run-state.ts`) That this is the right moment for an alert is a choice. [U]
- An account that was never tried gives an alert at once, because the import tries a new account at any time of day. This includes an
  account that the consent does not cover. [U]
- A stored state that is not valid gives an alert at once, because the import refuses the account until it is repaired. [U]
- An imported day far after today counts like one far before it: after a wrong clock the import can be stopped for as long. [U]
- Without a consent, or with an ended one, there is no alert, and the condition is not over either. Only a recent imported day ends it. [U]
- A consent that cannot be read is handled as one that has not ended, because the import does not work then either. [U]
- `alerts.import_max_age_days` is an integer from 1 to 3650 and optional. `src/config` fills in 3, so the alert is always on and nothing can hide
  that it is off. [U]
- The import command's line does not show an earlier failed fetch when the account is not due [V] (read in its SPEC,
  § Output). So the check command gets an option `--show-imports`, and the text of the alert names it. That is one more follow-up task, as
  T102 was for the tax card. [U]
- `src/ingest` offers a new function with three kinds of progress. `storedImportedTo` stays as it is. [U]
- An account of which only the balance fails gives no alert. [U]
- 10 criteria, so no split. No ADR, no new fact, no new dependency and no change to stored data. [U]
- The days in the examples were calculated with the time zone data of Node.js in this session. [V]

Proposed for the spec phase (settled above):
- Everything is read from what is stored, so the alert also comes when the import command is no longer started. No new outcome is stored,
  so stored data does not change. [U]
- No new data for too long: the imported day is more than a configured number of calendar days before today in `sync.timezone`. An account
  without purchases is no alert, because the imported day still moves on. [U]
- One failed fetch is no alert, because the next sync time often repairs it. The spec decides whether a stored response that cannot be
  imported is a condition of its own or is covered by the number of days. [U]
- An account that was linked but never imported must not stay silent. The spec decides from when its days are counted. [U]
- The condition of an account is over when its import works again, so a later stop is a new alert. [U]
- The config option is optional, so an existing instance config still loads. The spec decides what its absence means, and the check
  or the alert command must not hide that the alert is off. [U]
- The text is fixed. It names the condition and where to look, and no account, bank, day or code. [U]
- An account whose consent has ended gives only the alert about the consent, if the spec can decide that from the values it gets. [U]
