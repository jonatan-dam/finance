---
id: T106
title: "Config: the number of days without an import"
module: config
type: feature
risk: normal
spec: src/config/SPEC.md#import-age
allow_deps: false
depends_on: [T103]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The instance config can say after how many calendar days without an import an account gives an alert. This adds the optional field
`alerts.import_max_age_days` (an integer from 1 to 3650, default 3), which `src/alerts/SPEC.md` § Config options (T103) defines, to the
SPEC, schema and types of `src/config` and to `config/example.json` (synthetic value). A config without the field stays valid, and the
loader then returns 3, so the returned `alerts` always has the field and the alert is on. The spec phase writes a new section in
`src/config/SPEC.md` first, because that SPEC rejects unknown keys.

Not in this task:
- Reading the setting: the alert command does that, and it has its own follow-up tasks.
- The alert for an import that fails or stops (IA1 to IA10 of `src/alerts/SPEC.md`).
- A value that turns the alert off, or a number of days per bank or account.
- A change to the other fields of `alerts` or to `sync`, or a check across these fields.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The name, the limits, the default and the synthetic example `5` come from `src/alerts/SPEC.md` § Config options and are not chosen again
  here. [V] (read there)
- The default is a setting of the app, not a public rate, limit or tax value, so it needs no fact in `data/`. [U]
- The risk is normal: the field is a number of days, without an amount, a secret or network access. [U]
- `fixtures/config/valid.json` stays without the field, so it shows that an existing config stays valid. [U]
- The spec phase checks whether an approved test builds an `AlertsConfig` or compares a whole returned `alerts` section with its input. If
  so, the new section names the file, so that the tests phase may change it. [U]
