---
id: T014
title: Config schema for planner options
module: config
type: feature
risk: normal
spec: src/config/SPEC.md#config-options
allow_deps: false
paths: []
created: 2026-12-11
---
## Goal

Add the instance-config fields that `src/planner/SPEC.md` (§Config options, T006) needs to the
`src/config` SPEC, schema, types and `config/example.json` (synthetic values):

- top-level `planner`: `savings` (`kind` `"amount"` or `"percent"`, with `monthly_ore` exactly when
  the kind is `amount` and `percent` exactly when it is `percent`) and `past_spending_months`
  (integer ≥ 1, default 6).
- top-level optional `planner_web` (widened by T007; `src/planner-web/SPEC.md` § Config options):
  `port` (integer 1024–65535, default 8790), `allowed_hosts` (list of lower-case `host` or
  `host:port` strings, no scheme or path, default `[]`), `session_idle_minutes` (integer 1–1440,
  default 30), `cookie_secure` (boolean, default false) and `baseline_path_ref` (`secret:<name>`,
  required).

The planner itself takes `PlannerOptions` as an argument; mapping the config to it belongs to the
caller (`planner-web`, T007). Starts after the T006 spec gate.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Whether `planner` is required or optional with defaults when an instance has no planner [?].
- Money in øre, rates as decimal strings in percent, as for the rest of the config.
