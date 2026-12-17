---
id: T036
title: "Loans: make rate steps required in the schedule"
module: loans
type: bug
risk: money
spec: src/loans/SPEC.md#rate-changes-within-a-schedule
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal

Make `LoanSchedule.rateSteps` a required field in `src/loans/types.ts`, as the SPEC's
`LoanSchedule` type already states (§ Rate changes within a schedule). T035 left it optional because
the approved tests read it with `?.` and `??`, and lint (`no-unnecessary-condition`) fails on them once
the field is required. The tests phase amends those reads, and the exports type test then checks the
required form only. Behaviour does not change: `loanScheduleFromConfig` already always sets the field.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Type `bug`: the code type deviates from the SPEC, which already says the field is required; no new
  SPEC behaviour is expected [U].
- Risk `money`: the change is type-only, but it touches the loan schedule result [U].
- The approved tests to amend are the reads of `rateSteps` with `?.`/`??` in
  `schedule-from-config.rate-changes.test.ts` and `schedule-from-config.rate-changes.properties.test.ts`,
  the type check in `schedule-from-config.exports.test.ts`, and any such reads in `tests/helpers/`
  (the spec phase confirms the list) [U].
- Out of scope: any change to how rate steps are computed [U].
