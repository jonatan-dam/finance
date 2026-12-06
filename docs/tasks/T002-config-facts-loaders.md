---
id: T002
title: Instance-config schema and facts loaders
module: config
type: feature
risk: normal
spec: src/config/SPEC.md#instance-config
allow_deps: false
paths: []
created: 2026-12-06
---
## Goal

Define the instance-config schema with zod in `src/config` and a loader that fails closed with clear
messages; make `config/example.json` validate against it. In `src/facts`, add the fact schema
(`src/facts/schema.ts`), loaders for `data/facts.json` and `data/tax/<year>.json`, lookup by fact id,
and `pnpm facts:due`. See also `src/facts/SPEC.md`.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Depends on T001 for the `Money` type used in config amounts.
- Whether loaders read files directly or through `store` [?] (module rule: only store touches disk).
- zod is the validation library (ADR 0001); adding it needs `allow_deps` or a setup chore [?].
