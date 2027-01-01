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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The spec phase takes the criteria from the section of T191 and does not write new rules, unless that section has a gap. [U]
- The risk is security: the function handles the store key and the mail password, and decides what leaves the machine. [U]
- The approved test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`) lists the files that may import `src/secret-refs`. The test-writer adds the file of this module that T191 names, title included, as T093 did for
  the check command. [L]
- No new dependency, outside host or config option. [V] (read in `src/alerts/SPEC.md` § What runs the alerts and § Sending by e-mail)
