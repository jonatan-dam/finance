---
id: T096
title: "Alerts: consent that ends soon and balance that does not match (spec)"
module: alerts
type: spec-only
risk: security
spec: src/alerts/SPEC.md#alert-conditions
allow_deps: false
depends_on: [T073, T089]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
Write `src/alerts/SPEC.md` § Alert conditions in place of the "TBD" lines for consent expiry and balance mismatch. The app decides
which alerts are due from the stored consents and the balance check, gives each one a text without amounts, and reports each condition
once and not at every run. `src/reconcile/SPEC.md` § What alerts read, `src/consent-command/SPEC.md` § Out of scope and
`src/ingest/SPEC.md` § Out of scope leave this work to alerts. It builds on `readBankConsent` (T073), `checkBalances` (T089) and
`alerts.consent_warn_days` of the config, all merged. No code.

In scope:
- The types and the pure functions that turn a bank's consent end, and the result of the balance check, into alerts that are due: the
  rules, the limits of each rule, the key that names one condition, the fixed texts and the wrong input. At most 12 acceptance
  criteria, with invariants and synthetic examples.
- How the app remembers which alerts were sent: what is kept, when an alert counts as sent, and what a failed sending or a stop halfway
  does. The spec describes what the store must offer; a follow-up task of the module `store` specifies and builds it.
- Which module reads the config, the secrets and the store and calls these functions, and what it needs from the part that sends.
- `src/alerts/CLAUDE.md` § Imports: the rule about `src/reconcile`, as § What alerts read there asks. Small matching changes in other
  specs and `CLAUDE.md` files, only where they list who may import a module or what is still to be built.
- § Config options, § Out of scope and § Open questions. Each piece of later work gets its own `Follow-up task:` line, in the order in
  which the pieces must be built.

Not in this task:
- Code.
- § Tax-card gap: T097 specifies it. Its "TBD" lines stay until then.
- How an alert is sent: the mail server, its secret and the way to speak to it. A new outside host, a new dependency and how secrets
  are stored are reserved for the owner. The spec only says what the sending part gets and must answer, and names the open choice in
  § Open questions, so that a later planning session can put it to the owner.
- A change to the rules or the results of the balance check, or to the stored consents.
- Alerts for failed imports, stored events or problems of a push, and a page that shows alerts (ADR 0013).

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/alerts/SPEC.md` § Acceptance criteria. This task has no code; the task that builds the functions meets the
criteria.

- [ ] AL1 Exports, imports (only types of `src/reconcile`), no clock or network, no new dependency.
- [ ] AL2 Before the end of a consent: at most one alert, for the lowest warning day not below the days left; none for an end after the
      year 9999.
- [ ] AL3 At the end and after it, only "consent ended", also for an end before 1970; null gives none.
- [ ] AL4 Days left are calendar days in the time zone, also around a change of the clock.
- [ ] AL5 A new consent id starts again.
- [ ] AL6 One alert per confirmed gap; none for the other gaps, `equal`, `unconfirmed` and `unknown`.
- [ ] AL7 `error` gives one alert per account; every other kind says that it is over.
- [ ] AL8 The exact texts and subject, with nothing of the input but the warning day.
- [ ] AL9 Nothing already sent is planned again; one message, each text once, with the keys for both outcomes.
- [ ] AL10 Keys that are over are forgotten; unknown keys stay; the lists are sorted without repeats.
- [ ] AL11 Wrong input throws `RangeError` without a value; every valid `Date` is accepted as the end of a consent.
- [ ] AL12 The examples A1 to A17, B1 to B6 and P1 to P8.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done, repaired after round 1 of the spec gate; waits at the spec gate.
- **Done:** `src/alerts/SPEC.md` § Alert conditions (AL1 to AL12, invariants, examples A1 to A17, B1 to B6, P1 to P8), what the app
  remembers, what runs the alerts and what the sending part must do; the import rules of `src/alerts`; matching references in the specs
  of `src/reconcile`, `src/consent-command` and `src/check-command`. Commits: `T096: hand-off spec` (two).
- **Repaired after round 1 (S7):** the SPEC said that a stored consent never has an end that `consentAlerts` refuses, which was wrong.
  Every valid `Date` is now accepted: an end after the year 9999 gives no alert, and one before 1970 has ended (rules 2 and 3, AL2, AL3,
  AL11, A15 to A17). § What runs the alerts now also says what happens with a wrong clock, a consent call that rejects, and any answer
  of the sending part other than `sent`.
- **Next step:** the spec gate. After the merge, T097; then a task for the first `Follow-up task:` line in `src/alerts/SPEC.md` § Out of
  scope.
- **Failing checks:** none (`pnpm check:fast`: types pass, no test is affected; `pnpm public:check` passes). `pnpm check` was not run by
  hand.
- **Files changed:** `src/alerts/SPEC.md`, `src/alerts/CLAUDE.md`, `src/reconcile/SPEC.md`, `src/consent-command/SPEC.md`,
  `src/consent-command/CLAUDE.md`, `src/check-command/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Spec first, because the SPEC of this module is a draft. The tax-card gap is a separate spec task, so that each stays within 12
  criteria. The tasks that build them are written after the specs are approved. [U]
- The risk is security: the alerts will leave the machine, so what their text can hold matters. [U]

Read from the specs and the code, to keep:
- `readBankConsent` gives a consent's random id and `validUntil`, also when that has passed, and never a session id. The id changes at
  every renewal. Today only the import command may import that module (`src/consent-command/CLAUDE.md` § Imports). [V]
- From the balance check, alerts use only `mismatch`, and in it only gaps with `confirmed: true`. The account and the `to` of a gap name
  one condition. `unconfirmed` is never an alert. What alerts do with `error`, and with an account that stays `unknown`, is decided in
  this spec (`src/reconcile/SPEC.md` § What alerts read). [V]
- `alerts.channel` can only be `email`, and `alerts.to` is one address. The config has no mail server and no secret for one. [V]
- `alerts.consent_warn_days` is a list of different integers ≥ 1, without a fixed order. [V]
- Network I/O in `src/alerts` is allowed for the alert channel only, and only `src/store` writes to disk (ADR 0003). [V]

Decided in the spec phase, without an interview:
- The proposals below are used, except the one about ids, with the refinements that follow. [U]
- The message names no bank or account id. The user of the app chooses the ids, so one could be the name of a bank, and a mail stays with
  a provider outside the machine. The commands in the text show the ids. A config option could add them later. [U]
- All new alerts of a run go in one message, with each text once. So there is one sending and one save per run, and a first run on a store
  with many old gaps gives one line. [U]
- An `error` is one condition while it lasts, whatever its code. The key is forgotten once the account gives another result. Consent and
  gap keys are never forgotten. [U]
- Of the balances, `unknown` and a high `newerNotCompared` give no alert. [U]
- The store keeps one sealed list of keys with a revision. When it cannot be read, nothing is sent, because every old alert would then go
  out at every run. [U]
- A consent that cannot be read is a line and exit code 2 of the alert command, not an alert. [U]
- `src/alerts` gets the result of the check and imports only types. The new module `src/alert-command` calls `checkBalances` and
  `readBankConsent`. That is narrower than what `src/reconcile/SPEC.md` allowed, so its text was changed. [U]
- A consent counts as ended from `validUntil` on, as for an import. [V] (read from `src/ingest/schedule.ts`)
- The end of a stored consent has no limit on its year: the adapter takes what `Date.parse` accepts, and the stored document is only
  checked for a valid instant. [V] (read from the code)
- An end whose day is after the year 9999 gives no alert, instead of an error or a line. One odd value must not stop the alerts of the
  other banks. The check of the stored consents stays as it is, because changing it is not in this task. [U]
- A wrong clock ends the alert command with exit code 1, and nothing is sent or saved. The import command also gives 1 for a clock that
  is wrong from the start. [U]
- The days left in the examples were calculated with the time zone data of Node.js in this session. [V]
- 12 criteria, so no split. No ADR (ADR 0003 already covers the network and the disk), no new fact and no new config option. [U]
- How a mail is sent is an open question in the SPEC, for a later planning session to put to the owner. [?]
- Step 1 of `docs/runbooks/consent-renewal.md` reads the account from the alert, which no longer fits. The SPEC has a `Follow-up task:`
  line for it. [V]

Proposed for the spec phase (settled above):
- Consent: one alert per consent id and warning day. When several warning days have passed at once, only the nearest one is sent. A
  consent that has ended without a renewal gives one alert of its own. A renewal has a new id, so it starts again. [U]
- Days left are counted in calendar days in `sync.timezone`, with examples on both sides of midnight and of a clock change. [U]
- Balance: one alert per account and `to` of a confirmed gap. An `error` gives one alert per account until the account can be checked
  again. A long `unknown` gives no alert, because it is often a setting; the spec records that choice. [U]
- The text names the condition, the configured bank or account id and the command to run. It has no amount, no balance, no nickname and
  no text from a bank. Whether an id may stand in a mail is decided in the spec. [U]
- An alert is recorded as sent only after the sending part has said so. A stop between the two can send it twice, which is better than
  never. [U]
- The functions stay pure, with the current time as an argument. A separate small command module reads config, secrets and store, as
  for the balance check. [U]
