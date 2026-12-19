---
id: T050
title: "Actual sync: implement the push run"
module: actual-sync
type: feature
risk: money
spec: src/actual-sync/SPEC.md#connection
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal
Implement `runPush` from the Connection section of `src/actual-sync/SPEC.md` (specified in T049). One run
opens the budget through an injected `ActualClient`, plans each account with the existing push logic, carries
out the plan, reads the result back and always closes the client. Preview mode changes nothing, too many
deletes block only that account, and a failed client call stops the run. Tests use a fake client with
synthetic entries; nothing talks to a real Actual server yet.

Not in this task:
- The client that wraps `@actual-app/api`, with the API key, time limits and the folder for the budget copy:
  needs its own spec task, after the placeholder facts are checked.
- The config fields for the account mapping and the run settings: a follow-up config task. `runPush` takes
  its own input types, so it does not wait for it.
- Storing the `pushed` list, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate; C1 to C17 in § Acceptance criteria › Connection)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The behaviour was specified in T049 (C1 to C17, invariants, examples Y1 to Y10). The spec phase should only
  confirm it, or change it where a gap is found. [L]
- ADR 0015 is still "proposed". Its status is to be settled at the spec gate. [U]
- 17 criteria are above the guideline of about 12. They describe one function, so no split is assumed. [U]
- Risk is `money`: the run creates, changes and deletes entries with amounts and returns balances. The API
  key, network and disk belong to the client task. `security` would select the same phases [V]
  (`.claude/roles.json`).
- `allow_deps: false`: the run only uses the `ActualClient` interface, so `@actual-app/api` is not needed. [L]
- The tests phase has to amend the export list in `push.boundaries.test.ts`, because `runPush` becomes a new
  runtime export (C1, P13 as amended in T049). The implement phase must not touch that test. [L]
- The six open `actual.api.*` placeholder facts do not block this task (SPEC § Open questions). [L]
