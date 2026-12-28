---
id: T124
title: "Deployment: systemd services and timers that start the commands (spec)"
module: deployment
type: spec-only
risk: security
spec: src/deployment/SPEC.md#services-and-timers
allow_deps: false
depends_on: [T081, T094, T114, T120, T122]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
Create `src/deployment/SPEC.md` and `src/deployment/CLAUDE.md` for the systemd service and timer files with which a Linux machine starts the commands
of the app in the right order without a person: import, then push, then check, and a backup after an import. Roadmap G7 asks for these files. The
requirements for whoever starts a command already exist in § Starting the command of `src/import-command/SPEC.md`, `src/push-command/SPEC.md`,
`src/check-command/SPEC.md` and `src/backup-command/SPEC.md`; this SPEC says how the files meet them. The alert command does not exist yet, so the SPEC
gives it its place in the order and a follow-up task. No code and no service files.

In scope:
- Which files there are, their names, where they are in the repository, and which program and options each service starts.
- The order, and what happens to the later commands when an earlier one ends with exit code 1 or 2 or by a signal: a failed import or an
  exit code 2 that stays does not keep the push, the check or the backup from running. No command is started again before its next planned time.
- How often each timer starts, what happens after the machine was off, and how the user of the app changes a time without editing a file of the
  repository.
- What the services give a command: the system user, the two variables `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`, no secret in an argument or in the
  environment, no other open files, and a waiting time after the stop signal that is long enough for the import and the push.
- Which limits of systemd on files, network and rights the services use, and what each command still needs to write or reach.
- What the user of the app fills in, with placeholders only, and what must never be in the files.
- At most 12 acceptance criteria that a test can check by reading the files as text, invariants, one synthetic example for each file, and a check by hand
  on a machine with systemd.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built: the files (T125), the install guide
  (T126), and starting the alert command, which comes after the alert command itself (`src/alerts/SPEC.md` § Out of scope).

Not in this task:
- The service and timer files, their tests and the install guide.
- Any change to a command, to its exit codes or to its requirements for a start.
- The alert command, and how a mail is sent.
- A service or timer for the restore: only a person starts it (`src/backup-command/SPEC.md` § Entry file of the restore).
- A service for the planner page, containers, other service managers, and copying backups to another place.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The tasks T120 and T122 left these files for the time when all commands that they start exist. They are specified now without the alert
  command, because that one waits for the owner's decision on how a mail is sent (`src/alerts/SPEC.md` § Open questions), and nothing in
  the files for the other commands depends on it. The goal stays open until the alert command is started too. [U]
- A module of its own, `src/deployment`, holds the SPEC and the files, because every SPEC is in a directory under `src/`. It holds no program of the
  app, and no other module imports from it. [U]
- The goal names the import, push, check and alert commands. The backup gets a timer of its own that the user of the app turns on separately, because
  `src/backup-command/SPEC.md` expects a scheduler, and a config without the section `backup` would give exit code 1 at every start. [U]
- The secrets stay files in the directory of `FINANCE_SECRETS_DIR` (ADR 0012). Another way to store or hand over a secret, for example one of systemd
  itself, would be a decision of the owner and is not proposed. [U]
- What the SPEC says about how systemd behaves gets a label: [V] only with a dated primary source, for example the manual of the version that was
  read; else [L]. How units that belong together run in order, also after one of them fails, is the main thing to look up. [U]
- The files open no listening port and name no new outside host. [U]
