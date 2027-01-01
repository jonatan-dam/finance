---
id: T191
title: "Alert command: find and send the alerts that are due (spec)"
module: alert-command
type: spec-only
risk: security
spec: src/alert-command/SPEC.md#alert-command
allow_deps: false
depends_on: [T163]
paths: []
created: 2027-01-01
source: roadmap G5
---
## Goal
Create `src/alert-command/SPEC.md` and `src/alert-command/CLAUDE.md` for the command that warns the user of the app. It reads the config, the secrets and the store, finds out which alerts are due,
sends the new ones in one e-mail and remembers their keys. `src/alerts/SPEC.md` § What runs the alerts gives the requirements, with the three additions under "What the alert command does with it"
(§ Tax-card gap, § Import that fails or stops, § Sending by e-mail). The line "Alert command (spec)" in its § Out of scope asks for this SPEC. The command is a composition root like
`src/check-command`. No code.

In scope:
- The function behind the command, with everything from the process injected, also the clock, `connect` and the random bytes: the arguments, the one order of all steps (those of § What runs the alerts
  and the three additions together), the lines, the messages, the exit codes and the failures.
- What is refused at the start with exit code 1, and which cause is told first: config, no `alerts.mail_server`, secrets, mail password, store. Nothing is sent or saved then.
- A config without banks or accounts, and a store without any consent, import or sent key.
- What still counts when one part cannot be read (one consent, the import progress of one account, `data/`), with the line and exit code of each. When the list of sent keys cannot be read,
  nothing is sent.
- Sending and saving: which keys are saved after `sent`, after `failed`, after a call that rejects and without a message; no save when the list did not change; a save that fails or meets another revision.
- What a stop signal does at each point, and the longest time that the command takes, for the service file that comes later.
- What is never printed: a key, an id of a consent, an address, a host, a user name, an amount, a day, or text from the mail server. Whether a line about a part that cannot be read names the configured id of the
  bank or account, as the other commands do.
- At most 12 acceptance criteria for the function (T192), with invariants and synthetic examples. If 12 are not enough, the tax card and the imports become a second part with its own anchor and
  `Follow-up task:` line, and T192 builds the first part.
- § Config options (only options that exist), § Imports and disk, and § Out of scope with a `Follow-up task:` line for each later piece, in the order in which they must be built: the function; the entry file with its
  script; the runbook for the mail settings. The service file keeps its line in `src/deployment/SPEC.md`.
- Small matching changes in other specs and `CLAUDE.md` files, only where they list who may import a module or what is still to be built: `src/secret-refs` (SR1), `src/consent-command` and `src/alerts`.

Not in this task:
- Code, and any change to the rules, keys or texts of the alerts, to `sendAlertMail` or to the stored list.
- The steps of the entry file, how the command is started and the check by hand. T193 specifies them.
- The three follow-ups of T163 about bytes from the mail server. They stay follow-up lines in its task file.
- Service or timer files, a second channel, reminders, and a schedule inside the app.

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/alert-command/SPEC.md` § Acceptance criteria. This task has no code; T192 builds the function and meets the criteria.

- [ ] AC1 Exports, fields, imports and values per module, no new dependency, and the list of SR1 with `src/alert-command/start.ts`.
- [ ] AC2 Any argument is refused with 1, never repeated, before the config is read.
- [ ] AC3 Each refusal at the start gives 1 with its message, also a config without a mail server; the first cause is reported; nothing is contacted.
- [ ] AC4 One message with the alerts of all four rules, in their order; each setting counts; every configured bank is read.
- [ ] AC5 A consent or import progress that cannot be read: its line, code 2, and everything else still counts; a stored state that is not valid is an alert.
- [ ] AC6 `data/` that cannot be loaded: a line and code 2, no tax-card alert, the others are sent; an `unknown` gap changes nothing.
- [ ] AC7 A list of sent keys that cannot be read: nothing is sent or read further, code 2.
- [ ] AC8 A wrong clock: code 1, nothing sent or saved; `now` is read once.
- [ ] AC9 One call to send, with exactly the right values; each failure gives its word, `alerts: not sent` and 2.
- [ ] AC10 Which keys are saved after each result; no save without a change; each failure to save gives its line and 2.
- [ ] AC11 Never rejects, only the fixed lines, no marker in them, the store always closed.
- [ ] AC12 No other row changes; no store file; no bank and no account; the examples X1 to X16.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waiting for the spec gate.
- **Done:** the SPEC and `CLAUDE.md` of `src/alert-command` (AC1 to AC12, invariants, examples X1 to X16); the amendment of SR1 for `src/alert-command/start.ts`; matching
  references in `src/alerts` and `src/consent-command`. Commit: "T191: hand-off spec".
- **Next step:** the spec gate, then T192 (the function) and T193 (the entry file).
- **Failing checks:** none known; no code was changed, so no test was run by hand.
- **Files changed:** `src/alert-command/SPEC.md` and `src/alert-command/CLAUDE.md` (new), `src/alerts/SPEC.md`, `src/alerts/CLAUDE.md`, `src/consent-command/SPEC.md`,
  `src/consent-command/CLAUDE.md`, `src/secret-refs/SPEC.md`, `src/secret-refs/CLAUDE.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Spec first, because the module has no SPEC yet. The function and the entry file are tasks of their own, as for the check command (T090, T093, T094). [U]
- The risk is security: the process holds the store key and the mail password, and a message leaves the machine. [U]
- The module is `src/alert-command`, the name that `src/alerts/SPEC.md` § What runs the alerts already uses. [V] (read in this repository)
- No new dependency, outside host, config option or way to store secrets. The only host contacted is the mail server in the config (ADR 0025); the settings exist since T162. [V] (read in this repository)
- ADR 0025 is still proposed. This task follows it, as T162 and T163 did, and does not change its status. [U]
- The tax card and the imports are part of the first version, because their rules are already built (T104, T108) and roadmap G5 asks for both. [U]
- No argument is needed: the command prints no amounts or days, so there is nothing to ask for. Proposed: any argument is refused without being repeated. [U]
- Proposed: one file, `src/alert-command/start.ts`, imports `src/secret-refs`, as in the other commands. [U]

Decided in the spec phase, without an interview (unattended run):
- 12 acceptance criteria, so no split: the tax card and the imports stay in the first part. [U]
- The list of sent keys is read first. When that fails, the command ends at once and reads nothing else, because nothing could be sent anyway. [U]
- The clock is read after everything else has been read, and once. `src/alerts/SPEC.md` only asks for "after step 3". [U]
- A wrong clock gives exit code 1 also when a line about a part that cannot be read came before it, because nothing was sent or saved. [U]
- Without a bank or an account there is no shortcut as in the check command: the tax card still counts. [U]
- One line on stdout says `none new`, `sent` or `not sent`, without a number of alerts. Lines about a part that cannot be read name the configured id of the bank or account, as the
  import and check commands do; the mail never does. [U]
- No stop flag and no signal handler: a signal may end the process at any moment, and the worst effect is a second mail, which `src/alerts/SPEC.md` already accepts. A flag would
  need up to 65 seconds to stop. [U]
- An internal function `runAlerts` gets the store and the sending function as arguments, because `io` cannot make them reject a call. The check command has the same kind of
  function for its imports. [U]
- A password that `sendAlertMail` refuses shows only at the first message. Checking it at the start would repeat rules of `src/alerts`. Open question in the SPEC. [U]
- The longest time, 65 seconds for the sending plus the waits for the store, was counted in the code and not measured. [L]
- No new fact, config option or ADR. ADR 0025 covers the sending. [V] (read in this repository)
