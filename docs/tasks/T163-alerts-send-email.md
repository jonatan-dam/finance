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
From `src/alerts/SPEC.md` § Sending by e-mail, which has the full rules, and § Synthetic examples, which has C1 to C3, M1 to M4, V1 to V10, F1 to F13 and N1 to N10. One
approved test file changes, `src/alerts/alert-conditions.exports.test.ts`, as the SPEC says above these criteria.

- [ ] EM1 `src/alerts/index.ts` exports the function `sendAlertMail` and the types `MailServer`, `AlertMail`, `MailConnection`, `MailIo`,
      `MailFailure` and `MailResult` next to the other names of this module. Only files named `src/alerts/mail-*.ts` import from `node:tls`
      (the values `rootCertificates` and `checkServerIdentity`, and types) and `node:stream` (types), and only they use `setTimeout` and
      `clearTimeout`. The rest of AL1 still holds, for them too, and there is no new dependency.
- [ ] EM2 Each wrong input of V1 to V10 resolves to `invalid-input` without a call of `connect`, and each accepted one there reaches `sent` with
      a server that accepts everything. Changing the server, the lines or `now` after the call changes nothing that is written.
- [ ] EM3 `connect` is called exactly once, with exactly the seven options of §Connection, `servername` equal to `host` and `ca` deep-equal to
      `rootCertificates`. They are the same with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`.
- [ ] EM4 Before `secureConnect` nothing is written, also when the greeting is there already; after it, that greeting counts and the result is
      `sent`. With `authorized` false the result is `tls`, nothing is ever written, and the connection is closed.
- [ ] EM5 With a real TLS server and certificates made at run time (§How the certificate check is tested): a known authority and the right name
      give `sent`. An unknown authority, another name, an expired certificate and a server that greets in plain text and offers STARTTLS each
      give `tls`, and the server gets no command. All of this also holds with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`.
- [ ] EM6 The conversations C1 to C3 are exactly as shown, byte for byte, and no command is written before the last byte of the answer to the
      one before it.
- [ ] EM7 The message of C1 has exactly the bytes of the example M1, and M2 to M4 give what is shown. `randomBytes` is called once, with 16.
- [ ] EM8 Each case of F1 to F13 gives the reason shown, writes nothing more after the answer that decided it, and closes the connection. For
      each step, every code from 200 to 599 that is not accepted there gives the reason of that step.
- [ ] EM9 Each case of N1 to N10 gives the result shown.
- [ ] EM10 An `error`, an `end` and a `close` each give `network` before `connect` and at every step from 1 to 7, and `tls` between `connect` and
      `secureConnect`. `connect` that throws gives `network`. A server that is silent at any of these points gives `timeout` after 60_000 ms and
      not before, also when it sends one byte of an answer every second.
- [ ] EM11 After the 250 of step 7 the result is `sent` for each of these after `QUIT`: an answer with any code, bytes without a form, an `error`,
      an `end`, a `close`, and silence, which takes 5_000 ms. After every result `destroy` has been called, no timer is left, and an `error`
      event of the connection does not become an uncaught error.
- [ ] EM12 With markers as host, user, password, both addresses, in every answer of the server and in the error of the connection, no result
      holds a marker for any reason, and nothing is written to `console`, stdout or stderr. Outside the login of step 3 the password and its
      base64 are in nothing that is written to the server.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** § Sending by e-mail of `src/alerts/SPEC.md` was checked against its criteria, examples, the code of the module and the approved tests that read all source files.
  Seven small gaps are closed (see Decisions), and EM1 to EM12 are copied here. Commit: "T163: hand-off spec".
- **Next step:** the spec gate, then the tests phase: the exports test, a helper under `tests/helpers/` that makes certificates at run time, a server that follows a script, and
  stubs in `src/alerts/mail-*.ts`.
- **Failing checks:** none known. Only `pnpm public:check` was run, because only text changed.
- **Not checked:** that `MailConnection` and `MailIo` fit `connect` and `randomBytes` of Node.js; the SPEC labels it [L]. The type check of the tests phase shows it, when the
  test of EM5 passes the real ones.
- **Files changed:** `src/alerts/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The spec phase takes the criteria from § Sending by e-mail and does not write new rules, unless that section has a gap. [U]
- It comes after T162, because the settings that the function gets as an argument have the form that `src/config` returns. [U]
- `src/alerts/alert-conditions.exports.test.ts` lists every export and import of the module and refuses `node:` built-ins, so its lists have to change. The spec phase names that
  file in the SPEC, so that the tests phase may change it. [L]
- No private key or certificate for tests is committed. How the certificate check is tested is in the section of T161. [U]

Decided in the spec phase, without an interview. Each closes a gap in which a test or the code would have had to guess; no rule that was there is weaker:
- All arguments are read before `connect` and never again, so that what was checked is what is sent (EM2). [U]
- `ca` is an array with the same entries as `rootCertificates`, and not the same object: that list is read-only in the types of Node.js, and the option takes an array that is
  not (EM3). [V] (read in the installed type definitions)
- Bytes that arrive before `secureConnect` are kept and read after the check as the start of the greeting (EM4). [U]
- The login methods of several `AUTH` lines count together (N10). [U]
- A line of an answer is looked at once its LF is there, so the pieces in which it arrives do not matter (N1 and the property test). [U]
- Bytes in the same piece as the last 250 are ignored: `QUIT` is still written, and they do not end the wait (N8). [U]
- A password with half of a surrogate pair is wrong input, because UTF-8 cannot hold it unchanged (V4). [V] (follows from the rule "unchanged")
- No other approved test needs a change: those that read all files of `src` look for other names and imports. [L] (read, not run)
- ADR 0025 is proposed, not accepted. This task builds what it and the merged section say, as T155 did for ADR 0024, and changes no accepted ADR. [U]
- 12 acceptance criteria, so no split. No new fact and no new setting. [U]

## Before first use
- With a mail server and a mailbox of their own, the user of the app does the checks H1 to H5 of `src/alerts/SPEC.md` § Check by hand. It can only be done once the alert command can be
  started. Never by an AI session.
