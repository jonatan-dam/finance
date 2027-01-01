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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Spec first, because the module has no SPEC yet. The function and the entry file are tasks of their own, as for the check command (T090, T093, T094). [U]
- The risk is security: the process holds the store key and the mail password, and a message leaves the machine. [U]
- The module is `src/alert-command`, the name that `src/alerts/SPEC.md` § What runs the alerts already uses. [V] (read in this repository)
- No new dependency, outside host, config option or way to store secrets. The only host contacted is the mail server in the config (ADR 0025); the settings exist since T162. [V] (read in this repository)
- ADR 0025 is still proposed. This task follows it, as T162 and T163 did, and does not change its status. [U]
- The tax card and the imports are part of the first version, because their rules are already built (T104, T108) and roadmap G5 asks for both. [U]
- No argument is needed: the command prints no amounts or days, so there is nothing to ask for. Proposed: any argument is refused without being repeated. [U]
- Proposed: one file, `src/alert-command/start.ts`, imports `src/secret-refs`, as in the other commands. [U]
