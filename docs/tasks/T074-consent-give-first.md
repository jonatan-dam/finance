---
id: T074
title: "Consent command: give a first consent"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#give
allow_deps: false
paths: []
created: 2026-12-25
---
## Goal
Build `runConsentCommand` with `give <bank>` for a bank that has no consent yet (`src/consent-command/SPEC.md` § Start of a
command, § Give and renew, § Linking, § Ending sessions, § Output, § Messages and § Exit codes). The user of the app
approves at the bank, pastes the address of the page they were sent to, and links the delivered accounts to configured
accounts. Every session that may be open is in the store before the next step (ADR 0020). It builds on T073. The behaviour
was approved in T070 and is not reopened, except for errors found in the spec phase.

Not in this task:
- What only a renewal needs: suggestions from earlier links, the extra confirmation of a dropped or changed link, the
  check of the new session after the old one was ended, and two commands for one bank at the same time (CC7, CC8, CC11,
  CC12 and the examples G2, G3, G4 and G7). Follow-up task.
- `status`, `revoke`, the entry file, the hidden prompt in a real terminal and the check by hand. Follow-up task.
- A request to the aggregator from a test.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The criteria are CC2, CC4, CC5, CC6, CC9, CC10 and CC14, the rest of CC1, and CC21 for G1, G5, G6 and G8. [U]
- The spec phase settles what `give` does until the renewal is built when the bank already has a consent, and what the
  other arguments do until they are built. Nobody can start the command before the entry file exists. [U]
- Risk is `security`: the task handles session ids, one-time codes, the signing key and requests to the aggregator. [L]
- `allow_deps: false`: only the repository's own modules are needed. [L]
- The facts `enable_banking.api.redirect_parameters` and `.session_end_effect` have label [V], but two details stay unknown
  [?]: whether `state` is there after a refusal, and whether ending an old session can end a newer one. The SPEC already
  covers both: `other-attempt`, and step 10 of `give`.
