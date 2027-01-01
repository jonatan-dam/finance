---
id: T196
title: "Tests only: early, extra and too many bytes from the mail server"
module: alerts
type: tests-only
risk: security
spec: src/alerts/SPEC.md#send-email
allow_deps: false
depends_on: [T163, T195]
paths: []
created: 2027-01-01
source: roadmap G5
---
## Goal
New tests hold the three rules that T195 writes into `src/alerts/SPEC.md` § Sending by e-mail. No approved test covers them: several pieces before the certificate check, too many bytes before it, and more bytes after an answer that
refuses. They run `sendAlertMail` of T163 with the fake connection of its tests, without a network, and with synthetic values.

Not in this task:
- A change to code of the app or to a SPEC. When a test shows that the code does something else than the section says, stop and report it: the repair is a task of its own.
- A change to an approved test or to an existing fixture. Helpers in `tests/helpers/` may be added, and existing ones reused.

## Acceptance criteria (copied from the approved SPEC section)
Written before T195. Where the section of T195 says something else, the section holds, and the difference is recorded under Decisions. "The check" is the event `secureConnect` with `authorized` true.

- [ ] **Early pieces.** A complete greeting and then a second piece, both before the check, give `protocol` after the check and not before it, and nothing is written. This holds for a second piece that is a whole answer and for one
      that is a part of a line.
- [ ] **A greeting in parts.** A greeting of one line and one of several lines, each cut into three or more pieces that all arrive before the check, count as the greeting, and the result is `sent` when the other answers are those
      of an accepting server.
- [ ] **Too many early bytes, the check passes.** 65_537 bytes before the check, in one piece and in several, give no result before the check and `protocol` after it. Nothing is written. Exactly 65_536 early bytes are read as
      usual: a refusing greeting of that length gives `server-refused`.
- [ ] **Too many early bytes, the check fails.** With 65_537 bytes before it, `secureConnect` with `authorized` false gives `tls`. So does an error, an end and a close after `connect` and before `secureConnect`. When none of them
      comes, the result is `timeout` at the time limit. Nothing is written in any of these cases.
- [ ] **More bytes after a refusal.** In each of the steps 1 to 6, and in each of the three answers of the login with `LOGIN`, an answer with a code that is not accepted and more bytes in the same piece give `protocol`, and nothing
      more is written. The same answer without more bytes gives the reason of its step. Both hold for an answer of one line and for one of several lines.
- [ ] **After every result** of these tests the connection is closed and no timer is left, and the result has no field but `kind` and `reason`.

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- It is a tests-only task, because the code follows the three rules already. [V] (read in `src/alerts/mail-send.ts` and `src/alerts/mail-answers.ts` on 2027-01-01)
- The new tests go in a file of their own, so that no approved test file changes. [U]
- The risk is security, because the tests are about what an unchecked or misbehaving server can bring about. [U]
- The two numbers of bytes come from `MAX_ANSWER_BYTES`, a technical constant of the module and not a fact; it is not exported, so the tests write it out, as the approved ones do. [V] (read in
  `src/alerts/SPEC.md` § Limits on 2027-01-01)
