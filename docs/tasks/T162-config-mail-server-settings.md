---
id: T162
title: "Config: the settings of the mail server for alerts"
module: config
type: feature
risk: security
spec: src/config/SPEC.md#alert-mail-server
allow_deps: false
depends_on: [T161]
paths: []
created: 2026-12-29
source: roadmap G5
---
## Goal
The instance config can name the mail submission server that sends the alerts: the host, the port, the user name, the sender address and a `secret:<name>` reference to the
password. This adds the settings that `src/alerts/SPEC.md` § Config options (T161) defines to the SPEC, schema and types of `src/config`, and to `config/example.json` with
synthetic values. A config without them stays valid, so no existing instance config breaks. The spec phase writes a new section in `src/config/SPEC.md` first, because that
SPEC rejects unknown keys.

Not in this task:
- Reading the settings or the password, and connecting to the server: T163 builds the sending, and the alert command has its own follow-up tasks.
- Deciding what a missing mail server means when an alert is due: that belongs to the alert command.
- A setting that allows STARTTLS, plain text or an unchecked certificate. There is none, and a key that looks like one is rejected as unknown.
- A change to `alerts.channel`, `alerts.to` or the other fields of `alerts`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The names, types, rules and defaults come from `src/alerts/SPEC.md` § Config options (T161) and are not chosen again here. If that section leaves one open, the spec phase picks
  the stricter reading and records it. [U]
- The settings are optional as a group: all that are required are there, or none is. [U]
- The password is only a `SecretRef`; a password written in the config itself is rejected, and no error message holds a value. [V] (`src/config/SPEC.md` § Validation rules, for
  secret fields)
- `fixtures/config/valid.json` stays without the settings, so it shows that an existing config stays valid. [U]
- Synthetic values use reserved example names only, such as `mail.example.com` and `alerts@example.com`. [U]
- The risk is security, because the settings decide which host gets a password. [U]
