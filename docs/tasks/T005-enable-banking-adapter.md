---
id: T005
title: Enable Banking adapter (spec)
module: adapters/enable-banking
type: spec-only
risk: security
spec: src/adapters/enable-banking/SPEC.md#adapter-interface
allow_deps: false
paths: []
created: 2026-12-06
---
## Goal

Write `src/adapters/enable-banking/SPEC.md`: the bank-agnostic adapter interface, request signing
with the app key held only on the production machine, consent handling, read-only scope, error and
rate-limit behaviour, and the profile schema for bank quirks. No code.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Bank-agnostic; quirks are instance-config profiles, not code (ADR 0003).
- Requests are signed with the app owner's own RSA key [V]; the key never touches the development
  machine.
- A Mock ASPSP test bank exists [V] but needs an account; whether tests or CI can use it [?].
- Consent length per bank [?]; PSD2 allows up to 180 days [V].
