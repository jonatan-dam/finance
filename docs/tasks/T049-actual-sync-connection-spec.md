---
id: T049
title: "Actual sync: server connection (spec)"
module: actual-sync
type: spec-only
risk: security
spec: src/actual-sync/SPEC.md#connection
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal
Write the Connection section of `src/actual-sync/SPEC.md`: how the app talks to the user's self-hosted Actual
server through `@actual-app/api`. The spec defines how it connects with the API key, reads accounts and
entries, carries out a `PushPlan`, reads the balances back and closes the connection again. It also settles
where the API's unencrypted local budget copy may live and when it is removed, what happens on errors, an
interrupted push or a version mismatch, and what may be logged. No code.

Not in this task:
- Code, and adding `@actual-app/api` to `package.json`: the implementation task.
- The config fields `accounts[].actual.account_id` and `.start_date`: a follow-up config task.
- Storing the `pushed` list, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers the API key, network access and an unencrypted budget copy on disk.
  Amounts pass through unchanged; their rules are already settled in § Push. [U]
- `allow_deps: false`: this task writes no code. The implementation task needs `allow_deps: true` and must
  amend `push.boundaries.test.ts` in its own tests phase. [L]

Questions the spec has to settle:
- Local budget copy: `@actual-app/api` keeps an unencrypted copy under `dataDir`, and shutdown does not
  delete it [V] (fact `actual.api.local_budget_copy`). ADR 0003 lets only `src/store` write to disk, so the
  spec needs a decision here, probably a new ADR. [L]
- Creating entries: `addTransactions` does no matching, while `importTransactions` can merge a new entry into
  a hand-typed one, which would break P10 [V] (fact `actual.api.import_matching`).
- Record ids: no length limit on `imported_id` was found in the source [V] (fact `actual.api.imported_id`),
  but very long ids are untested [?]. If they do not fit, a shorter form is needed, which also affects § Push.
- Versions: the API does not compare its version with the server's, but refuses an incompatible budget file
  with `out-of-sync-migrations` [V] (fact `actual.api.version_compatibility`). The last open question about
  this in the SPEC still says unknown and should be updated.
- The order in which creates, updates and deletes are carried out, and what the caller gets back when only
  some of them succeeded. `pushedAfter` is saved only after all have succeeded (§ Push).
- Whether the user's Actual rules also run on an update. [?]
- Budgets with end-to-end encryption: whether they are supported, and how the extra password is handled. [?]
