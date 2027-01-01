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
- **Phase and state:** merge gate: status written as merged
- **Done in the implement phase:** commits "T163: move the mail types to their own file", "T163: check the input before sending", "T163: build the message",
  "T163: read the answers and follow the conversation" and "T163: send over a checked TLS connection". All 517 tests in `src/alerts` pass, EM1 to EM12 among them. No test was changed.
- **Done in the tests phase:** tests for EM1 to EM12 and the five property tests of the SPEC, two test helpers, and stubs. Commit: "T163: hand-off tests". All in `src/alerts/`:
  - `alert-conditions.exports.test.ts` (approved file, changed as the SPEC says): EM1. Exports, types, the imports of `mail-*.ts`, and timers only there.
  - `send-mail.input.test.ts`: EM2. V1 to V10 with the last accepted and first refused value of each limit, input that throws when read, and changes after the call.
  - `send-mail.connection.test.ts`: EM3 and EM4. The seven options, one call of `connect`, and nothing written before the check.
  - `send-mail.tls.test.ts`: EM5. A real TLS server on the loopback address, with certificates made in memory.
  - `send-mail.conversation.test.ts`: EM6 and EM7. C1 to C3 byte for byte, M1 to M4, names of days and months, UTC.
  - `send-mail.answers.test.ts`: EM8 and EM9. F1 to F13, every code from 200 to 599 at every step, N1 to N10, and the limit of bytes.
  - `send-mail.ends.test.ts`: EM10 and EM11. Broken and silent connections at every point, the goodbye, and what is left after every result.
  - `send-mail.secrecy.test.ts`: EM12. Markers in every value, answer and error, for every result.
  - `send-mail.properties.test.ts`: the five invariants of § Invariants › Sending by e-mail.
- Proof: 231 tests in 9 files pass with the throwaway implementation. Shown to fail: 223 on the stubs, 6 on 55 deliberate faults, 2 by the type check only. Not checked
  (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the code review and the security pass, then the merge gate.
- **Failing checks:** `pnpm test`: 9 tests in `src/actual-sync` (B11 and B14), which fail inside the AI sandbox only and did so before this task. `pnpm check` stops there, so its
  parts were run one by one: types, lint, format, tool tests, golden, fixtures, secrets and public check all pass.
- **Files changed:** in the implement phase `src/alerts/mail-types.ts`, `mail-input.ts`, `mail-message.ts`, `mail-answers.ts`, `mail-conversation.ts` and `mail-send.ts` (new),
  `src/alerts/types.ts`, `src/alerts/index.ts`, `docs/STATUS.md` and this file; in the tests phase the nine test files above, `tests/helpers/mail.ts`, `tests/helpers/certificates.ts`.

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

Decided in the tests phase:
- `connect` and `randomBytes` of Node.js fit `MailIo`: the type check passes with the real ones in the test of EM5. [V] (run on 2027-01-01, Node.js 26.13.1)
- No other approved test needs a change: all of them hold in the proof run. [V] (run on 2027-01-01)
- The certificates of the tests have fixed days of validity (2020 to 2049, the expired one until 2021), so that the tests do not depend on the day. [U]
- An `end`, `error` or `close` is given to the function as the event alone, so each is tested by itself. [U]
- The exports test also refuses `AbortSignal`, `crypto` and `Math.random` in `mail-*.ts`, for "no other timer, clock or random source" in the SPEC. [U]

Decided in the plan phase:
- Only `mail-send.ts` touches the connection and the timers. The input check, the message, the reader of answers and the conversation are pure files of their own. [U]
- The rules for a host name and an address are written again in `mail-input.ts`: `src/config` does not export them, and EM1 allows no import from it. [V] (read in the code and the
  exports test on 2027-01-01)
- The three questions about the SPEC are open questions of the plan, each with a recommended answer. [U]

Decided in the implement phase, as the plan recommends:
- In steps 1 to 6, more bytes in the same piece after a complete answer give `protocol`, also when the answer refuses. No test covers it. [U]
- More than 65_536 bytes before `secureConnect` give `protocol` only after the check of the certificate; when that check fails, the result is `tls`. [U]
- All pieces that arrive before `secureConnect` are joined and read as one piece. No test covers a second piece after a complete greeting. [U]

## Follow-ups
The three decisions of the implement phase are where the code goes beyond or departs from the text of `src/alerts/SPEC.md`. For each, the follow-up either writes the rule of the code into the SPEC or changes the code and its tests.

Follow-up task: Alerts: SPEC and code agree on bytes that arrive before the certificate check (§ Connection): the pieces are joined and read as one, so a second piece after a complete greeting gives `protocol`, while § Conversation names only the same piece.

Follow-up task: Alerts: SPEC and code agree on more than `MAX_ANSWER_BYTES` before the certificate check (§ Conversation): the SPEC counts when a piece arrives and gives `protocol`; the code judges after the check, so a failed check gives `tls`.

Follow-up task: Alerts: SPEC says that in steps 1 to 6 more bytes in the same piece give `protocol` before the code is judged, also for a refusing answer (§ Conversation), with a test.

## Before first use
- With a mail server and a mailbox of their own, the user of the app does the checks H1 to H5 of `src/alerts/SPEC.md` § Check by hand. It can only be done once the alert command can be
  started. Never by an AI session.
