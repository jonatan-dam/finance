---
id: T197
title: "Deployment: service that starts the alert command, and the SB1 route in the time to stop (spec)"
module: deployment
type: spec-only
risk: security
spec: src/deployment/SPEC.md#services-and-timers
allow_deps: false
depends_on: [T125, T126, T186, T193]
paths: []
created: 2027-01-01
source: roadmap G7
---
## Goal
`src/deployment/SPEC.md` says how the machine also starts the alert command without a person, as the last one after the import, the push and the check. Roadmap G7 names that command, and the last `Follow-up task:` line of § Out of
scope asks for its service. What the command needs is in § Starting the command of `src/alert-command/SPEC.md`; this SPEC says how the files meet it. The same change brings DP9 up to date, which counts only the aggregator although the
import command also has the SB1 route (T186). Text only: no service file, test or code.

In scope:
- `finance-alert.service`: its entry file, its place in `finance.target`, and `After=` the import, the push and the check. It runs whatever the others ended with.
- What happens when the config has no `alerts.mail_server`: the command then gives exit code 1 at every start. The SPEC says what the user of the app sees, and that this keeps no other command from running.
- The order of the backup and the alert command, so that the order of all units has no circle.
- What the service may write and reach: the directory of the store, the mail server and looking up its name. Its time to stop and its time limit for a run, by § Stop signal and longest time of `src/alert-command/SPEC.md`.
- The criteria DP1 to DP12, the invariants, the synthetic examples, the table of cases and the check by hand, wherever they count or name the files, the services or the order. Also the places outside them that say that the alert
  command does not exist yet or that there are four services, and the same in `src/deployment/CLAUDE.md`.
- DP9: `TimeoutStopSec=` of the import is also more than the longest time of § Stop signal on the SB1 route (`src/import-command/SPEC.md`), with the values of `adapters.sb1` in `config/example.json`. The open question that calls the
  aggregator the one route goes.
- Which approved tests and helpers must change for this, by name, and what changes in each. T198 changes no other one.
- § Out of scope: `Follow-up task:` lines for T198 (the file and its tests) and T199 (the two runbooks), and T125 and T126 marked as done. The line on the service in `src/alert-command/SPEC.md` § Out of scope stays true or is corrected.

Not in this task:
- The service file, the target, the tests and the runbooks.
- A change to the alert command, its exit codes or what it needs for a start, and a change to any other command.
- A timer of its own for the alerts, a new placeholder, a new config option, and a message when a service fails or a timer is off.
- Another way to store or hand over the mail password. It stays a secret file (ADR 0012, ADR 0025).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The service is the last one in `finance.target`, as `src/deployment/SPEC.md` § Order and failures and § Out of scope already say. It gets no timer of its own. [V] (read there on 2027-01-01)
- `finance.target` always asks for the service, also on a machine without mail settings. Exit code 1 then shows that no alert can be sent, and nothing else is affected. Recommended, because a step of its own to turn it on could be
  forgotten without anybody noticing. The spec phase may choose otherwise and says why. [U]
- The service needs the network, unlike the check, and writes only the directory of the store, where the list of sent alerts is. [V] (read in `src/alert-command/SPEC.md` § Effect on the store and § Imports and disk on 2027-01-01)
- The mail server is no new outside host: the owner chose it as the channel, and the private config names it (ADR 0025). No port is opened. [V] (read there on 2027-01-01)
- With the example values the SB1 route needs 124 s and the aggregator 1632 s, so `TimeoutStopSec=30min` stays. [V] (read in `src/import-command/SPEC.md` § Stop signal on the SB1 route on 2027-01-01)
- The criteria keep their numbers DP1 to DP12 and are changed in place, because the tests name them. [U]
- What systemd does keeps the labels that the SPEC has. Nothing was tried with a running systemd. [U]
