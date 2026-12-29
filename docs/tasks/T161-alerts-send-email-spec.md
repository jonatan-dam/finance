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
From `src/alerts/SPEC.md` § Sending by e-mail, which has the full rules, and § Synthetic examples, which has C1 to C3, M1 to M4, V1 to V10, F1 to F13 and N1 to N9. They are
built by T163.

- [ ] EM1 `src/alerts/index.ts` exports the function `sendAlertMail` and the types `MailServer`, `AlertMail`, `MailConnection`, `MailIo`, `MailFailure` and `MailResult` next to
      the other names of this module. Only files named `src/alerts/mail-*.ts` import from `node:tls` (the values `rootCertificates` and `checkServerIdentity`, and types) and
      `node:stream` (types), and only they use `setTimeout` and `clearTimeout`. The rest of AL1 still holds, for them too, and there is no new dependency.
- [ ] EM2 Each wrong input of V1 to V10 resolves to `invalid-input` without a call of `connect`, and each accepted one there reaches `sent` with a server that accepts
      everything.
- [ ] EM3 `connect` is called exactly once, with exactly the seven options of §Connection, `servername` equal to `host`. They are the same with `NODE_TLS_REJECT_UNAUTHORIZED`
      set to `0`.
- [ ] EM4 Before `secureConnect` nothing is written, also when bytes of the server are there already. With `authorized` false the result is `tls`, nothing is ever written, and
      the connection is closed.
- [ ] EM5 With a real TLS server and certificates made at run time (§How the certificate check is tested): a known authority and the right name give `sent`. An unknown
      authority, another name, an expired certificate and a server that greets in plain text and offers STARTTLS each give `tls`, and the server gets no command. All of this also
      holds with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`.
- [ ] EM6 The conversations C1 to C3 are exactly as shown, byte for byte, and no command is written before the last byte of the answer to the one before it.
- [ ] EM7 The message of C1 has exactly the bytes of the example M1, and M2 to M4 give what is shown. `randomBytes` is called once, with 16.
- [ ] EM8 Each case of F1 to F13 gives the reason shown, writes nothing more after the answer that decided it, and closes the connection. For each step, every code from 200 to
      599 that is not accepted there gives the reason of that step.
- [ ] EM9 Each case of N1 to N9 gives the result shown.
- [ ] EM10 An `error`, an `end` and a `close` each give `network` before `connect` and at every step from 1 to 7, and `tls` between `connect` and `secureConnect`. `connect` that
      throws gives `network`. A server that is silent at any of these points gives `timeout` after 60_000 ms and not before, also when it sends one byte of an answer every second.
- [ ] EM11 After the 250 of step 7 the result is `sent` for each of these after `QUIT`: an answer with any code, bytes without a form, an `error`, an `end`, a `close`, and
      silence, which takes 5_000 ms. After every result `destroy` has been called, no timer is left, and an `error` event of the connection does not become an uncaught error.
- [ ] EM12 With markers as host, user, password, both addresses, in every answer of the server and in the error of the connection, no result holds a marker for any reason, and
      nothing is written to `console`, stdout or stderr. Outside the login of step 3 the password and its base64 are in nothing that is written to the server.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; the section waits for the spec gate.
- **Done:** `src/alerts/SPEC.md` § Sending by e-mail with EM1 to EM12, its invariants and examples, the settings `alerts.mail_server` for T162 in § Config options, and § Out of
  scope and § Open questions brought up to date; ADR 0025 (proposed); the rules and imports in `src/alerts/CLAUDE.md`. Commit: "T161: hand-off spec".
- **Next step:** the spec gate. After the merge: T162 (config), then T163 (code).
- **Failing checks:** none known. Only `pnpm public:check` was run, because only text changed.
- **Not checked:** that the types `MailConnection` and `MailIo` fit `connect` and `randomBytes` of Node.js. A trial in memory was refused by the permissions of the session, so
  the SPEC labels it [L]; the type check of T163 shows it.
- **Files changed:** `src/alerts/SPEC.md`, `src/alerts/CLAUDE.md`, `docs/adr/0025-alert-mail-submission.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Answered by the owner on 2026-12-29: one SMTP submission server, named in the private instance config; TLS from the first byte; the certificate is always checked; no fallback to
  STARTTLS or plain text; `node:tls` only and no new dependency; the password is a secret file by ADR 0012; e-mail only. The spec does not choose these again.
- ADR 0003 already allows `src/alerts` to use the network for the alert channel, so no accepted ADR changes. [V] (read there)
- What the section says about the mail protocols comes from general knowledge, because the session has no web access. Such statements are labelled [L] or [U], never [V]. [U]
- The port and the time limits are settings or technical bounds of the app, not public rates, limits or tax values, so they need no fact in `data/`. [U]
- Recommended: the user name is a plain setting, because the instance config is private; only the password is a secret reference. [U]

Decided in the spec phase, without an interview:
- ADR 0025 (`docs/adr/0025-alert-mail-submission.md`, proposed) records the owner's choices.
- Tried in memory with Node.js 26 on 2026-12-29, on the loopback address with certificates made for the trial: with the options set in the code, a wrong name, an expired
  certificate, an unknown authority and a plain-text server are refused, also with `NODE_TLS_REJECT_UNAUTHORIZED=0`; with the options left out, that variable lets an unknown
  authority through. [V] (own trial)
- The list of authorities is set to the one that comes with Node.js, so that the environment cannot widen it. The price: a server with its own authority cannot be used. [U]
- `connect` and `randomBytes` come in as arguments, as `fetch` does for the adapters; the options that make the connection safe are set inside the module. `now` is a value. [U]
- The reason for a failure is one of eleven fixed words, one per step, so that the user of the app can find a wrong setting without any text from the server. [U]
- Wrong input gives `invalid-input` and no `RangeError`, because the function never rejects. [U]
- Login with `PLAIN`, else `LOGIN`; never a sending without a login. Some servers list only `LOGIN` [L]. [U]
- The app greets with the constant `[127.0.0.1]`, and the message id has the domain of the sender address. [U]
- The time limit (60 s), the limit for the goodbye (5 s) and the largest size of the answers (65_536 bytes) are constants of the module. [U]
- An unexpected end after the message was written counts as not sent: twice is better than never, as § What the app remembers says. [U]
- The settings are one optional object, `alerts.mail_server`, so that they are all there or none is. The port is required and has no default. [U]
- Without that object the alert command refuses at the start with exit code 1, also when no alert is due, so that a missing setting shows at the first run. [U]
- 12 acceptance criteria, so no split. [U]

## Before first use
- With a mail server and a mailbox of their own, the user of the app does the checks H1 to H5 of `src/alerts/SPEC.md` § Check by hand, once the alert command can be started
  (T163 lists them too). Never by an AI session.
