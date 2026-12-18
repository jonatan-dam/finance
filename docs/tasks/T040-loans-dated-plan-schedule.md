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
- **Phase and state:** spec, in progress. Round 1 of the interview was asked; no answer yet. Nothing is
  written in any SPEC.
- **Done:** read the loans and config SPECs, `src/loans/` code, the T034 and T037 tests and helpers.
- **Next step:** start `/spec-task T040` again and ask the three questions below (offer the proposals as
  defaults). Then write § Dated plan in the schedule from config in `src/loans/SPEC.md`, amend the T033,
  T034, T035, T037 and T038 notes, and copy the criteria here.
- **Failing checks:** none (no check was run; only documents changed).
- **Files changed:** this file, `docs/STATUS.md`.

SPEC-QUESTION 1, past holidays and the term. `scheduleInputFromConfig` counts every payment day passed
against `term_months`, so under `extend` the extension is lost once a holiday is behind `asOf` [V:
`src/loans/schedule-input.ts`, read 2026-12-18]. Synthetic example: 12 months from January, holiday March
to May. On 1 June, 7 payments are left instead of 10; in January of the next year the result is
`term-ended` with 3 payments left.
- (a) Proposed: under `extend`, past payment days inside a configured holiday do not use up the term. This
  amends the T033 "Remaining months" rule and the T038 "Meaning" note that only days after `asOf` count.
  Past holidays must stay in config. `keep-end`, the `payment` form and loans without holidays do not change.
- (b) Keep the rule, and document that the user of the app raises `term_months`.

SPEC-QUESTION 2, row type.
- (a) Proposed: `LoanSchedule.rows` is always `readonly PlannedScheduleRow[]`. The SPEC must then list each
  approved test to amend: the `LoanSchedule` type test in `schedule-from-config.exports.test.ts`, whole-row
  `toEqual` checks in `schedule-from-config.compose.test.ts` and `schedule-from-config.rate-changes.test.ts`,
  and `composeReference` in `tests/helpers/schedule-from-config.ts`. Grep for the full list.
- (b) Keep `rows` and add an optional second list.

SPEC-QUESTION 3, entries without effect (dated on or before `asOf`, beyond the last row, or a holiday with
no payment day).
- (a) Proposed: not reported; the rows show what was applied.
- (b) Add a list of unused entries, each with a reason.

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

Spec phase (2026-12-18), spec-writer's proposals, put to the owner and not yet confirmed [U]:
- An extra dated between `asOf` and a later first payment goes with row 1. The forecast then slightly
  overstates interest.
- Extras on one payment whose sum is above the safe-integer limit give the same rows as the exact sum: the
  extra is capped at the remaining balance, so a sum limited to `Number.MAX_SAFE_INTEGER` is equivalent
  [L, derived from the T037 cap rule]. Nothing is thrown for the sum.
- Rows past the original term get their rate by the T035 row rate rules. `rowRatesFromSeries` works by
  period boundaries, so a lookup limit of `maxRows` for both forms does not grow the work (K15) [L, from
  `src/loans/row-rates.ts`].
- Known limit to document: after a past extra under `keep-payment`, the next balance entry spreads the loan
  over the full remaining term again, because config does not hold the kept payment. The user of the app can
  set `monthly_payment_ore` (annuity) or lower `term_months`.
- A holiday maps to rows k ≥ 1 whose payment day is in its range, and a range without such a row is dropped.
  Config holidays do not overlap, so the row ranges are disjoint and in order [L].
