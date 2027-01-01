---
id: T195
title: "Alerts: early, extra and too many bytes from the mail server (spec)"
module: alerts
type: spec-only
risk: security
spec: src/alerts/SPEC.md#send-email
allow_deps: false
depends_on: [T163]
paths: []
created: 2027-01-01
source: roadmap G5
---
## Goal
`src/alerts/SPEC.md` § Sending by e-mail says the same as the code of T163 in three cases where the two differ or the text leaves a gap. The user of the app sees no change: each case ends as "not sent" already, and only the failure
word is at stake. The three cases are the `Follow-up task:` lines in the task file of T163, § Follow-ups. This task writes the rule of the code into the SPEC, in § Connection and § Conversation, with examples and criteria:

1. **Bytes before the certificate check, in several pieces.** The code joins all pieces that arrive before `secureConnect` and reads them after the check as one piece. So a second piece after a complete greeting gives `protocol`.
   § Conversation speaks only of more bytes in the same piece.
2. **More than `MAX_ANSWER_BYTES` before the certificate check.** The code gives the result only after the check: `tls` when the check fails or the connection breaks before it, else `protocol`. § Conversation says that the bytes
   are counted when a piece arrives, which reads as `protocol` at once.
3. **More bytes after an answer that refuses, in steps 1 to 6.** The code gives `protocol` before it looks at the answer's code. § Conversation does not say which of the two counts. After step 7 the bytes are ignored, and the
   answer's code decides, as now.

Not in this task:
- A change to code, tests or fixtures. The tests are T196.
- Any other rule of § Sending by e-mail, such as the limits, the TLS options, the conversation or the message.

## Acceptance criteria (copied from the approved SPEC section)
The examples N11 to N22 are in `src/alerts/SPEC.md` § Synthetic examples, Sending by e-mail. "The check" is the event `secureConnect` with `authorized` true, and "early" is before that event. T196 writes the tests.

- [ ] EM13 Each case of N11 to N13 gives no result before the check and `protocol` after it, and nothing is written.
- [ ] EM14 In N14 and N15 nothing is written before the check, the early pieces together count as the greeting, and the result is `sent`.
- [ ] EM15 Each case of N16 to N18 gives no result before the check and the result shown after it, and nothing is written.
- [ ] EM16 After the early bytes of N16, each of these gives `tls`: `secureConnect` with `authorized` false, and an `error`, an `end` and a `close`
      between `connect` and `secureConnect`. When none of them comes, the result is `timeout` after 60_000 ms and not before. Nothing is written.
- [ ] EM17 In each of the steps 1 to 6, and after each of the three commands of the login with `LOGIN`, an answer with a code that is not accepted
      gives `protocol` when more bytes follow it in the same piece, and the reason of its step when none do. Both hold for an answer of one line
      and for one of several lines, and nothing is written after it. Each case of N19 to N22 gives the result shown.
- [ ] EM18 After every result of EM13 to EM17 `destroy` has been called and no timer is left, and the result has no field but `kind` and, for
      `failed`, `reason`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, done. It waits for the spec gate.
- **Done:** the three rules are in § Connection and § Conversation of `src/alerts/SPEC.md`, with EM13 to EM18, one property, the examples N11 to N22 and a line for T196 in § Out of scope (commit "T195: hand-off spec").
- **Next step:** the spec gate. After the merge, T196 writes the tests for EM13 to EM18.
- **Failing checks:** none known; this phase changed only text and ran no tests.
- **Files changed:** `src/alerts/SPEC.md`, `docs/tasks/T195-alert-mail-answers-spec.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The SPEC follows the code and not the other way round. In all three cases nothing is sent, nothing is written before the check, and no byte of an unchecked server decides the result, so the code is at least as strict. [U]
- EM1 to EM12 and the examples N1 to N10 stay as they are; the new examples and criteria get new numbers. No approved test needs a change. [L] (the tests for EM4, EM8 and EM9 were read on 2027-01-01, not run)
- The code was read in `src/alerts/mail-send.ts` and `src/alerts/mail-answers.ts`. [V] (read on 2027-01-01)
- The spec phase adds the tests-only task T196 to § Out of scope, and removes nothing there. [U]
- No new fact, setting, dependency or ADR. ADR 0025 stays as it is. [U]
- More than `MAX_ANSWER_BYTES` early bytes give `protocol` after the check whatever they say, also when they start with a complete greeting that refuses. The code counts before it reads. [V] (read in `src/alerts/mail-send.ts` on 2027-01-01)
- The results of N11 to N22 come from reading the code, not from a run. T196 shows whether they hold. [L]
- The public API and the config do not change, so the SPEC gets no new text there. There are no new open questions. [U]
- Six criteria, so the task is not split. [U]
