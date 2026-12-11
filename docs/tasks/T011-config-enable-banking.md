---
id: T011
title: Config schema for Enable Banking adapter options
module: config
type: feature
risk: normal
spec: src/config/SPEC.md#config-options
allow_deps: false
paths: []
created: 2026-12-11
---
## Goal

Add the instance-config fields that `src/adapters/enable-banking/SPEC.md` (§Config options, T005)
needs, to the `src/config` SPEC, schema, types and `config/example.json` (synthetic values):

- `banks[].aspsp` (`name`, `country`), required when `adapter` is `enable-banking` and forbidden otherwise;
- `profiles.<id>.balance_type` (optional non-empty string; the adapter requires it on its route);
- top-level `adapters.enable_banking`: `redirect_url`, `max_retries`, `retry_backoff_ms`, `max_pages`,
  `request_timeout_ms`.

Depends on the T005 spec gate.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Field names, types and synthetic examples as in `src/adapters/enable-banking/SPEC.md` §Config options.
- Whether `adapters.enable_banking` is required when no bank uses the route [?]; to be settled in the spec phase.
