---
id: T034
title: "Loans: use schedule input from config in the schedule caller"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#schedule-from-config
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal

Add a pure function in `src/loans` that turns one configured loan into its schedule: it resolves the
loan's yearly rate, calls `scheduleInputFromConfig` (T033), and then calls `amortisationSchedule` or
`scheduleFromPayment` according to the returned `kind`. The rate comes from `loans[].rate.value`, or
from `data/facts.json` by fact id for `loans[].rate.fact_prefix`. The caller passes the current
balance and its "as of" date; errors from the mapping, the rate lookup and the schedule functions are
returned as results. The spec phase writes the new section in `src/loans/SPEC.md` and moves "wiring
the mapping into a caller" and "resolving the rate" out of the T033 out-of-scope list.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The caller is a new function in `src/loans`, not planner-web or the store [U: decision, task
  interview 2026-12-17].
- The balance and its date are arguments; reading a manual balance from the store stays out of scope
  [U: decision, task interview 2026-12-17].
- The task resolves both rate forms, `rate.value` and `rate.fact_prefix` [U: decision, task interview
  2026-12-17].
- Risk is `money`: the function carries amounts and rates into the schedule [U].
- For the spec phase [U]:
  - How `rate.fact_prefix` maps to one fact id (which suffix, and which fact when several apply) is not
    defined yet; config only checks the prefix pattern [V: `src/config/SPEC.md`, rate fields].
  - Whether the facts data is passed in as an argument (keeping `src/loans` free of file reads) or the
    module imports `src/facts`. A16 today allows only `src/core` and, as types, `src/config`; a change
    there means amending approved A16 tests in the tests phase.
  - The error union of the new function (mapping errors, unknown or stale fact, schedule errors).
- Out of scope: planner-web or planner using the function, store reads, rate changes within a
  schedule, extra payments and payment holidays, row dates [U].
