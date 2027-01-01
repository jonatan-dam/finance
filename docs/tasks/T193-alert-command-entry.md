---
id: T193
title: "Alert command: entry file and the script finance:alert"
module: alert-command
type: feature
risk: security
spec: src/alert-command/SPEC.md#entry-file
allow_deps: false
depends_on: [T191, T192]
paths: []
created: 2027-01-01
source: roadmap G5
---
## Goal
The user of the app, or an outside scheduler, can send the alerts that are due with `pnpm finance:alert`. The task adds `src/alert-command/main.ts` and that script. The entry file gives the function of T192 the parts of
the real process, among them `connect` of `node:tls` and `randomBytes` of `node:crypto`, unchanged, and ends with its exit code. `src/alerts/SPEC.md` § Out of scope asks for it in the line "Alert command: entry file and
script".

The spec phase first writes the section "Entry file" with the anchor `entry-file`:
- The steps, `--disable-sigusr1` (ADR 0017), and the environment variables with which the command refuses to start. The models are `src/check-command/SPEC.md` § Entry file and, for a command that uses the network,
  `src/import-command/SPEC.md` § Entry file.
- A stop signal, closed outputs, the longest time until the process ends, and how the command is started, after the import command.
- How a test starts the program without contacting a mail server outside the machine.
- The check by hand, which takes over H1 to H5 of `src/alerts/SPEC.md` § Check by hand.

Not in this task:
- A change to what the function does or prints (T192).
- Service or timer files: a follow-up of `src/deployment/SPEC.md` § Out of scope (roadmap G7).
- Runbooks. What they still say about alerts is corrected by the tasks for the runbook of the mail settings and for the service.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The name of the script is `finance:alert`, because `src/deployment/SPEC.md` already plans the service `finance-alert.service`. [U]
- The implementer adds this one script to `package.json` and changes no existing one, as T094 did for `finance:check`. [U]
- The risk is security: the process holds the store key and the mail password and opens a connection. [U]
- No new dependency or listening port. The only outside host is the mail server in the config (ADR 0025). [V] (read in this repository)
- Proposed: the command refuses to start with `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` set, as the import command does. `sendAlertMail` checks the certificate in any case. [U]

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. Only `ok` or the failure word is reported, never an address, host or other real value.
- Put the mail server in the private instance config and its password in the secrets directory.
- Do the checks H1 to H5 of `src/alerts/SPEC.md` § Check by hand, with a mail server and a mailbox of their own: one mail arrives when an alert is due, its headers do not name the machine, and a wrong password, a port without
  TLS and a wrong host name each fail.
