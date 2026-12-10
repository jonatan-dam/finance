---
id: T010
title: Config schema for ingest matching options
module: config
type: feature
risk: normal
spec: src/config/SPEC.md#config-options
allow_deps: false
paths: []
created: 2026-12-10
---
## Goal

Add the instance-config fields that `src/ingest/SPEC.md` (§Config options, T004) needs, to the
`src/config` SPEC, schema, types and `config/example.json` (synthetic values):

- top-level `ingest`: `pending_match_window_days`, `pending_amount_tolerance_ore`,
  `pending_stale_after_days` (all required);
- `profiles.<id>.pending_match` (optional `window_days`, `amount_tolerance_ore`);
- `profiles.<id>.stable_id_field`, required exactly when `pending_has_stable_id` is true.

Starts after the T004 spec gate.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Field names and meanings come from the approved ingest SPEC (T004) [L until that gate].
