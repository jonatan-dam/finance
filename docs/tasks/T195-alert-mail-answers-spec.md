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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The SPEC follows the code and not the other way round. In all three cases nothing is sent, nothing is written before the check, and no byte of an unchecked server decides the result, so the code is at least as strict. [U]
- EM1 to EM12 and the examples N1 to N10 stay as they are; the new examples and criteria get new numbers. No approved test needs a change. [L] (the tests for EM4, EM8 and EM9 were read on 2027-01-01, not run)
- The code was read in `src/alerts/mail-send.ts` and `src/alerts/mail-answers.ts`. [V] (read on 2027-01-01)
- The spec phase adds the tests-only task T196 to § Out of scope, and removes nothing there. [U]
- No new fact, setting, dependency or ADR. ADR 0025 stays as it is. [U]
