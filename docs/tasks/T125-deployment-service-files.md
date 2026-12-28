---
id: T125
title: "Deployment: service and timer files for import, push, check and backup"
module: deployment
type: feature
risk: security
spec: src/deployment/SPEC.md#services-and-timers
allow_deps: false
depends_on: [T124]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
The repository has the systemd service and timer files that `src/deployment/SPEC.md` § Services and timers describes (T124). After the user of the app has
installed them, the machine starts the import, the push and the check in that order without a person, and a backup when its timer is turned
on. Each service starts `node` with the entry file of the command itself, as § Starting the command of the four commands asks. Tests read
the files as text and check them against the SPEC and against the entry files that exist in the repository.

Not in this task:
- The install guide (T126).
- Starting the alert command: it does not exist yet, and its service is a later task.
- A service or timer for the restore, and a service for the planner page.
- Any change to a command or to `package.json`, and any new dependency.
- Installing, enabling or starting a service on any machine.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The spec phase copies the criteria of T124 and adds only what is missing for a test. [U]
- The files are in `src/deployment/`, where the implement phase may write them. [U]
- The files hold placeholders and generic names only: no real path, user name, host or time of an installation. [U]
- The tests read the files and need no systemd, because the machine that runs the checks may not have it. A check with systemd's own tool is
  part of the check by hand. [U]
- One test makes sure that no file starts the restore program, because only a person may do that. [U]

## Before first use
- The check by hand of `src/deployment/SPEC.md` on a machine with systemd, with the test store, the test config and synthetic data only. It
  is done after the checks by hand of the four commands, and it can also cover their steps for a start by a scheduler: H5 of the import
  command, H4 of the check command and H4 of the backup command.
