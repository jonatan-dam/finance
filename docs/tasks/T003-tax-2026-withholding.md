---
id: T003
title: Tax 2026 withholding with golden tests
module: tax
type: feature
risk: money
spec: src/tax/SPEC.md#withholding
effort: high
allow_deps: false
paths: []
created: 2026-12-06
---
## Goal

Implement table withholding for income year 2026 in `src/tax` from published rules and
`data/tax/2026.json`. Golden tests compare against Skatteetaten's withholding tables in text format.
`pnpm golden:fetch` downloads them to `.cache/` and verifies a pinned SHA-256; the tables are never
committed. Tests skip with a clear message when the file is missing locally; CI always fetches, so it
never skips.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Never copy or vendor Skatteetaten's trekktabell Java code: it has no licence file [V].
- The text-format tables are published for testing payroll systems [V]; reuse terms [?], hence fetch
  with checksum instead of commit.
- Withholding is spread over 10.5 months [V] (fact `tax.withholding.months`).
- Depends on T001 (Money) and T002 (facts loader).
