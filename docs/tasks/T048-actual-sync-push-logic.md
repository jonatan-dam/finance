---
id: T048
title: "Actual sync: implement the push logic"
module: actual-sync
type: feature
risk: money
spec: src/actual-sync/SPEC.md#push
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal
Implement the Push section of `src/actual-sync/SPEC.md` (specified in T047) as pure functions:
`resolvePushTargets`, `planPush` and `actualBalance`. From the stored records and the entries Actual holds
now, the app decides what to create, update, delete or leave alone, so that a repeated or interrupted push
never makes duplicates and never overwrites what belongs to the user. Nothing talks to the Actual server yet.

Not in this task:
- The connection to the server (API calls, API key, logging, local budget copy): needs its own spec task.
- The config fields `accounts[].actual.account_id` and `.start_date`: a follow-up config task. The functions
  take their own structural input type, so they do not wait for it.
- Storing the `pushed` list, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The behaviour is already specified as P1 to P14, the invariants and the examples X1 to X16 in the SPEC.
  The spec phase is expected to confirm them, not to redesign them. [U]
- `allow_deps: false`: the push logic does no I/O, so `@actual-app/api` is not needed here. The task that
  implements the connection needs `allow_deps: true`. This corrects the note in `docs/STATUS.md`. [L]
- Risk is `money` because amounts cross the boundary to Actual. [U]
- The open `actual.api.*` facts do not block this task. If `actual.api.imported_id` shows that record ids do
  not fit, the connection spec chooses a shorter form, which could change the id form used here. [?]
