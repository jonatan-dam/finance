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
- **Phase and state:** merge gate: status written as merged
- **Done:** tests for EM13 to EM18 (commit "T196: hand-off tests"). Every test passes on the present code, so no repair task is needed. No code, SPEC, approved test, helper or existing fixture changed.
- **Next step:** the tests gate.
- **Failing checks:** none from this task. `pnpm test` fails in this session on 9 tests of B11 and B14 (`src/actual-sync/create-client.offline-budget.test.ts` and `create-client.download.test.ts`), also when these two files run
  alone; `docs/STATUS.md` § Known limits lists both as failing inside the AI sandbox only. `pnpm typecheck`, `pnpm fixtures:check`, `pnpm public:check` and `pnpm secrets:scan` pass, and lint ran as part of the proof.
- **Files changed:** `src/alerts/send-mail.early.test.ts`, `docs/STATUS.md`, this file.

What the test file covers:

- `src/alerts/send-mail.early.test.ts`: EM13 (N11 to N13), EM14 (N14, N15), EM15 (N16 to N18, each in one piece and in two ways of several), EM16 (`authorized` false, the three events and the time limit, for the same three ways),
  EM17 (steps 1 to 6 and the three answers of the login with `LOGIN`, each with and without more bytes, for answers of one and of several lines; N19 to N22), EM18 (checked at every result, and once for each kind of result with later
  events), and two property tests for the last invariant of § Sending by e-mail: one where the check passes and one where it does not.

Proof: 72 tests in 1 files pass on the existing code. Shown to fail: 0 on the stubs, 72 on 14 deliberate faults, 0 by the type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.

## Decisions and assumptions (with labels)
- It is a tests-only task, because the code follows the three rules already. [V] (read in `src/alerts/mail-send.ts` and `src/alerts/mail-answers.ts` on 2027-01-01)
- The new tests go in a file of their own, so that no approved test file changes. [U]
- The risk is security, because the tests are about what an unchecked or misbehaving server can bring about. [U]
- The two numbers of bytes come from `MAX_ANSWER_BYTES`, a technical constant of the module and not a fact; it is not exported, so the tests write it out, as the approved ones do. [V] (read in
  `src/alerts/SPEC.md` § Limits on 2027-01-01)
- The criteria above and EM13 to EM18 do not contradict each other. EM17 adds N22 (after the message, more bytes are ignored), which is tested too. [V] (read in `src/alerts/SPEC.md` on 2027-01-01)
- "In several pieces" is tested with pieces of 16_384 and of 30_000 bytes: with the first, only the last byte is too many; with the second, the limit falls inside a piece. The property tests cut at any place. [U]
- EM17 is tested with 11 codes, among them every code that some step accepts, not with all from 200 to 599: EM8 already tests those without more bytes. [U]
- The examples are in the test file and not in a fixture, as in the other tests of this section. [U]
