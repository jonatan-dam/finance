---
id: T021
title: Enable Banking adapter tests and implementation
module: adapters/enable-banking
type: feature
risk: security
spec: src/adapters/enable-banking/SPEC.md#adapter-interface
allow_deps: false
paths: []
created: 2026-12-13
---
## Goal
Implement the Enable Banking adapter specified in `src/adapters/enable-banking/SPEC.md` (§Adapter
interface, §Profiles), approved at the T005 spec gate (`docs/tasks/T005-enable-banking-adapter.md`).
Tests first from acceptance criteria A1–A28 and the synthetic examples, using an injected fake HTTP
client, a fake clock and sleep, and an RSA key pair generated at test time; then the implementation,
through the normal tests, plan and implement gates. No test or code path touches the network.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Criteria A1–A28 come from the SPEC section approved under T005 [V].
- Risk is security (request signing, tokens, network errors, no secrets in logs). The task also
  parses amounts into integer øre (A19–A22, A24), so the reviewer checks money handling too [L].
- The `enable_banking.api.*` facts are [V]; fixtures follow the checked API shapes, and API values
  come in through options, never as literals.
- Fact `enable_banking.access_limit_unit` is still [?]. The adapter is stateless and the daily limit
  belongs to the ingest schedule, so this task assumes no value for it; check before the tests phase
  whether the SPEC depends on it [U].
- Shared types (`FetchedTransaction`, `FetchBatch`, `AccountBalance`, `IsoDate`) may move to
  `src/core` here, as T005 noted [L]; the plan phase decides.
- The config fields the adapter reads are expected from T011 [L]; check before the tests phase.
- No new dependency: JWT signing uses Node's built-in crypto [U]; if that proves insufficient, stop
  and ask rather than add one.
- Synthetic fixtures only, each with `"_synthetic": true`. No real keys, tokens or account data.
- Out of scope: a Mock ASPSP smoke test (later, opt-in task).
