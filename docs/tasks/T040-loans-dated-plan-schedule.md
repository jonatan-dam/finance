---
id: T040
title: "Loans: apply dated extra payments and payment holidays in the schedule from config"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#dated-plan-in-the-schedule-from-config
allow_deps: false
paths: []
created: 2026-12-18
---
## Goal

`loanScheduleFromConfig` applies the planned extra payments and payment holidays that a configured loan
carries (T038): it maps each dated entry to a schedule row through the loan's payment days, builds the
T037 `SchedulePlan` together with the rate changes it already derives (T035), and calls the planned
schedule functions. The per-loan options `after_extra_payment` and `after_payment_holiday` become the
plan's `afterExtra` and `afterHoliday`. A loan without dated entries keeps the amounts and rate steps it
gets today. The spec phase writes the new section in `src/loans/SPEC.md` and updates the T034, T037 and
T038 notes that call this a follow-up.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Module `loans`, type feature, risk money: inferred from the title and the follow-up line in
  `docs/STATUS.md`, not asked [U].
- No new dependency (`allow_deps: false`) and no new config option; T038 already added the fields [U].
- The SPEC anchor `#dated-plan-in-the-schedule-from-config` is new; the spec phase creates the
  section [U].
- The date rules are already decided in `src/config/SPEC.md` § Dated extra payments and payment holidays,
  "Meaning": an extra goes with the first planned payment day on or after its date, and extras on the same
  payment are added together; a holiday covers every planned payment day in its inclusive range; entries
  dated on or before `asOf` are skipped; entries beyond the last row have no effect [V: that section].
- Out of scope: planner and planner-web using the result, store reads, row dates and day-count
  interest [U].

For the spec phase to settle:
- Whether `LoanSchedule.rows` always becomes `PlannedScheduleRow[]`, which adds `extra`, `capitalised`
  and `holiday` to every row, and which approved tests that changes [?].
- Whether the result also reports the applied plan, or entries that were skipped or had no effect [?].
- Rates on rows past the original term: `loanScheduleFromConfig` looks up row rates only up to
  `termMonths` for a loan with a term, but holidays under `extend` add rows after that [V:
  `src/loans/schedule-from-config.ts`, read 2026-12-18]. The lookup limit must cover those rows without
  the work growing with `max_schedule_rows` (K15).
- What happens when the sum of extras on one payment is above the safe-integer limit; config bounds each
  amount, not the sum [V: `src/config/SPEC.md`, "No other rule"].
- A first payment long after `asOf`: an extra dated between the two goes with row 1 under the date rule;
  confirm with an example [U].
