---
id: T198
title: "Deployment: service file that starts the alert command"
module: deployment
type: feature
risk: security
spec: src/deployment/SPEC.md#services-and-timers
allow_deps: false
depends_on: [T197]
paths: []
created: 2027-01-01
source: roadmap G7
---
## Goal
After the user of the app has installed the files, `finance.timer` starts the import, the push, the check and then the alert command, without a person. `src/deployment/systemd/` gets `finance-alert.service`, and `finance.target` asks for
it, as `src/deployment/SPEC.md` § Services and timers says since T197. The tests of T125 check the new file like the others, and DP9 also counts the longest time of the SB1 route.

Not in this task:
- The runbooks (T199).
- A change to a command, to `package.json` or to `config/example.json`, and any new dependency.
- A change to what the other services may write or reach, or to the times of the two timers.
- Installing, enabling or starting a service on any machine.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The spec phase copies the criteria of T197 and adds only what is missing for a test. [U]
- The tests phase changes only the approved tests and helpers that the SPEC names since T197; they say that there are seven files and four services. The implement phase changes no test. [U]
- In the existing service files only what the SPEC of T197 asks for changes, and the comment that says "all four services". [U]
- The tests read the files as text and need no systemd, as in T125. [U]
- The file holds placeholders and generic names only: no mail server, address, path or user of an installation. [U]

## Before first use
- The check by hand of `src/deployment/SPEC.md` on a machine with systemd, now with the alert service, after the check by hand of `src/alert-command/SPEC.md`. It can also cover H7 of that check. Synthetic data only, by the user of the
  app, never by an AI session.
