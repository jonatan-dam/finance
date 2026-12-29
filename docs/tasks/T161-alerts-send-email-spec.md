---
id: T161
title: "Alerts: send a message by e-mail (spec)"
module: alerts
type: spec-only
risk: security
spec: src/alerts/SPEC.md#send-email
allow_deps: false
depends_on: []
paths: []
created: 2026-12-29
source: roadmap G5
---
## Goal
Add a section § Sending by e-mail to `src/alerts/SPEC.md`: how the app gives one `AlertMessage` to one mail submission server and when it may say `sent`. It turns the
requirements of § What the sending part must do into rules that can be built and tested. The owner has settled the open question of § Open questions; the choices are under
Decisions below. The functions that decide which alerts are due exist (T098, T104, T108), but nothing sends them, so roadmap G5 is not met without this. No code.

In scope:
- An ADR in `docs/adr/` (status proposed) that records the owner's choices: one submission server from the private instance config, TLS from the first byte with the
  certificate always checked, no fallback, `node:tls` only, the password as a secret file (ADR 0012), e-mail as the only channel. It changes no line of an accepted ADR.
- The function, its types and its arguments: the message, the server settings, the two addresses, the password, and whatever it needs from outside (time, random values, the
  connection), so that tests need no real server. The result is `sent`, or `failed` with a fixed kind. It never rejects and makes one attempt per call.
- The TLS connection: which options are set explicitly, so that no default or environment variable can turn the check of the certificate or the host name off, and that
  nothing is sent before the check has passed. A server that offers only STARTTLS or plain text gives `failed`.
- The conversation with the server: each step, the answers that are accepted, answers of several lines, how login is done, and which login methods are supported.
- When the answer is `sent`: only after the server has accepted the whole message. A connection that ends or a time limit after the message was given is `failed`, so the
  alert can come twice, as § What the app remembers allows. A fault while saying goodbye does not undo `sent`.
- Limits: a time limit for the whole attempt and a largest size for what the server answers. Say for each whether it is a constant of the module or a setting.
- The message itself: headers, date, message id, line ends, lines that start with a dot, and that no value can add a header or a command. The name with which the app greets
  the server, and the message id, never give the name or address of the machine.
- The settings for `src/config`: names, types, rules, defaults and synthetic examples in § Config options, precise enough for T162. A config without them stays valid; say what
  the later alert command then does. State the port explicitly there, and that the settings never allow an unencrypted connection or an unchecked certificate.
- What is never logged or part of a result: the password, the user name, the addresses, the host and any text from the server.
- At most 12 acceptance criteria, with invariants and synthetic examples of whole conversations, for the code task T163. The criteria for the config belong to T162.
- How the certificate check is tested without a private key in this repository, and which part stays a check by hand, with its steps in the SPEC.
- § Out of scope and § Open questions brought up to date, with the `Follow-up task:` lines that remain, in the order in which they must be built. `src/alerts/CLAUDE.md` gets the
  new rules and the allowed import of `node:tls`, for the sending files only.

Not in this task:
- Code, and any change to the rules, keys or texts of the alerts that exist.
- The alert command, its entry file and its script (§ What runs the alerts): follow-up tasks with their own spec.
- Other channels, several servers or receivers, STARTTLS, login with OAuth, HTML mail, attachments, and a second attempt in the same run.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Answered by the owner on 2026-12-29: one SMTP submission server, named in the private instance config; TLS from the first byte; the certificate is always checked; no fallback to
  STARTTLS or plain text; `node:tls` only and no new dependency; the password is a secret file by ADR 0012; e-mail only. The spec does not choose these again.
- ADR 0003 already allows `src/alerts` to use the network for the alert channel, so no accepted ADR changes. [V] (read there)
- What the section says about the mail protocols comes from general knowledge, because the session has no web access. Such statements are labelled [L] or [U], never [V]. [U]
- The port and the time limits are settings or technical bounds of the app, not public rates, limits or tax values, so they need no fact in `data/`. [U]
- Recommended: the user name is a plain setting, because the instance config is private; only the password is a secret reference. [U]
