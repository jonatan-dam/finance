---
id: T047
title: Actual sync: push transactions and balances (spec)
module: actual-sync
type: spec-only
risk: money
spec: src/actual-sync/SPEC.md#push
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal

Write the Push section of `src/actual-sync/SPEC.md`: how the app sends clean transactions and account
balances to the user's self-hosted Actual Budget through `@actual-app/api`. The spec defines how stored
records map to Actual transactions, how pending, booked, changed and vanished items are mirrored, how a
repeated or interrupted push stays free of duplicates, and what pushing a balance means. It also covers
the account mapping, the øre conversion at the boundary, error results and what may be logged. No code.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Risk is `money` because amounts cross the boundary; the spec also covers the security side (API key
  handling, network to the Actual server only, logging). [U]
- `allow_deps: false`: this task writes no code. `@actual-app/api` is not in `package.json` yet, so the
  later implementation task needs `allow_deps: true`. [U]
- Amounts in the API are integers, value times 100 [V] (fact `actual.api.amount_integer_minor_unit`);
  plain numbers, not bigint [L].
- Out of scope: the fetch schedule and storing import plans (ingest), comparing balances and matching
  transfers (reconcile), and sending alerts. [U]

For the spec phase to settle:
- What "push balances" means in Actual: an opening balance, an adjustment transaction, or only a value
  handed to reconcile. Reconcile never auto-corrects a mismatch, so the two specs must agree. [?]
- Input type: `src/actual-sync` may not import `ingest`, where `IngestRecord` is defined. Either the
  module gets its own input type or a shared type moves to `src/core`. [?]
- Config has `actual.server_url`, `budget_ref` and `api_key_ref`; whether a mapping from configured
  accounts to Actual accounts is needed there, as a follow-up config task. [?]
- Which API calls give idempotent imports, updates and deletes, and how edits made by the user in Actual
  (category, notes) are preserved. Needs a primary source. [?]
- Behaviour when the server and the API package are on different releases. [?]
