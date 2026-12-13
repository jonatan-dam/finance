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
Tests first from acceptance criteria A1–A28 and the synthetic examples, using recorded-shape
synthetic responses through an injected fake HTTP client, a fake clock and sleep, and an RSA key pair
generated at test time; then the implementation, through the normal tests, plan and implement gates.
No test touches the network.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Owner brief (2026-12-13): feature, module adapters/enable-banking, risk security, no new
  dependencies unless the task explicitly allows one (it does not).
- Criteria A1–A28 come from the SPEC section approved under T005 [V].
- The task also parses amounts into integer øre (A19–A22, A24), so the reviewer checks money
  handling too [L].
- Facts are read by id. The `enable_banking.api.*` facts are [V]; fixtures follow the checked API
  shapes. No literal limits or endpoints in code: they come in through options from facts or config.
- `enable_banking.access_limit_unit` and `enable_banking.consent_length_per_bank`: use their current
  labels. While either is [?], behaviour treats it as unknown: no assumed access limit and no assumed
  consent length. At task creation `access_limit_unit` is [?] and `consent_length_per_bank` is [V]
  (check again before the tests phase).
- Shared types (`FetchedTransaction`, `FetchBatch`, `AccountBalance`, `IsoDate`) may move to
  `src/core` here, as T005 noted [L]; the plan phase decides.
- The config fields the adapter reads are expected from T011 [L]; check before the tests phase.
- No new dependency: JWT signing uses Node's built-in crypto [U]; if that proves insufficient, stop
  and ask rather than add one.
- Synthetic fixtures only, each with `"_synthetic": true`. No credentials of any kind: no real keys,
  tokens or account data.
- Out of scope: a Mock ASPSP smoke test (later, opt-in task).
