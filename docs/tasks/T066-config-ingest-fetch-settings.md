---
id: T066
title: "Config: fetch settings for ingest"
module: config
type: feature
risk: security
spec: src/config/SPEC.md#ingest-fetch-options
allow_deps: false
paths: []
created: 2026-12-22
---
## Goal
Add the new instance-config fields that `src/ingest/SPEC.md` § Config options (Schedule, T064) defines to the
`src/config` SPEC, schema, types and `config/example.json` (synthetic values): `sync.max_fetches_per_day`, and the
optional section `ingest.fetch` with `overlap_days`, `first_fetch_days` and `raw_retention_days`. A config without the
new fields stays valid; when `ingest.fetch` is present, its three fields are required. The spec phase writes a new
section in `src/config/SPEC.md` and stops at the spec gate.

Not in this task:
- Comparing `sync.max_fetches_per_day`, or the number of `sync.times`, with the daily limit from the facts: the import
  run does this (`limit-above-fact` and `too-many-sync-times`, F7).
- The due rule, the fetch window, the import run and deleting old raw responses (follow-up ingest tasks).
- The import command, which refuses to start without `ingest.fetch`, and the consent command.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Module is `config`, as for earlier option tasks (T010, T011, T014, T033, T038, T060); the field list, types and
  lower bounds come from `src/ingest/SPEC.md` § Config options [V] (repository source, 2026-12-22).
- Risk is security: the fields control how often bank data is fetched and how long raw responses are kept [U].
- The spec anchor `#ingest-fetch-options` is new; the spec phase may rename it and update this field [U].
- `sync.times`, `sync.timezone` and the existing `ingest.*` fields stay unchanged [V] (same SPEC section).
- `sync.max_fetches_per_day` is optional. When it is absent, the loader leaves it out and fills in no default, because
  the default is the fact `enable_banking.background_fetches_per_day` and config is not checked against facts [L].
- For the spec phase to decide: upper bounds for the day counts, and whether `overlap_days` below
  `pending_stale_after_days` is accepted without a message. The ingest SPEC only advises against it [U].
- No new dependency is needed [L].
