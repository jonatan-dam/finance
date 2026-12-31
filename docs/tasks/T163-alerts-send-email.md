---
id: T163
title: "Alerts: send a message by e-mail"
module: alerts
type: feature
risk: security
spec: src/alerts/SPEC.md#send-email
allow_deps: false
depends_on: [T161, T162]
paths: []
created: 2026-12-29
source: roadmap G5
---
## Goal
Build the sending function of `src/alerts/SPEC.md` § Sending by e-mail (T161). It gives one `AlertMessage` to the configured mail submission server over a connection that uses
TLS from the first byte, with the certificate always checked, and answers `sent` only when the server has accepted the whole message. Everything else is `failed` with a fixed
kind. It uses `node:tls` and no package, reads no config, secret or store itself, and makes one attempt per call. The tests use invented servers and synthetic values only.

Not in this task:
- The alert command, which reads the config, the secrets and the store, calls this function and remembers what was sent: follow-up tasks (§ What runs the alerts). Until then
  nothing calls the function.
- Any change to the rules, keys or texts of the alerts that exist, or to the settings of T162.
- STARTTLS, plain text, other channels and a second attempt in the same run.
- A message to a real mail server, also in a test.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The spec phase takes the criteria from § Sending by e-mail and does not write new rules, unless that section has a gap. [U]
- It comes after T162, because the settings that the function gets as an argument have the form that `src/config` returns. [U]
- `src/alerts/alert-conditions.exports.test.ts` lists every export and import of the module and refuses `node:` built-ins, so its lists have to change. The spec phase names that
  file in the SPEC, so that the tests phase may change it. [L]
- No private key or certificate for tests is committed. How the certificate check is tested is in the section of T161. [U]

## Before first use
- With a mail server and a mailbox of their own, the user of the app does the check by hand that § Sending by e-mail describes. It can only be done once the alert command can be
  started. Never by an AI session.
