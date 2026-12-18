# Plan: T040 Loans: apply dated extra payments and payment holidays in the schedule from config

Spec: `src/loans/SPEC.md` § Dated plan in the schedule from config, criteria D1–D18, examples E1–E18 and
table P. `allow_deps: false`: no new dependency.

**Do not start implementing yet.** The tests phase is not finished, and two frozen test lines would make
`pnpm check` fail after step 1. See Risks 1 and 2. Run `pnpm task unblock T040 tests` first.

The row engine (T037, `planned.ts`) does not change. The work is month arithmetic on payment days, a small
new internal file and the wiring in `loanScheduleFromConfig`.

## Steps (at most 7)

1. **Row type**: `src/loans/types.ts`. `LoanSchedule.rows` becomes `readonly PlannedScheduleRow[]`. Update
   its comment and the file header (T040). In the same step, do the wiring of step 4 with empty `extras`
   and `holidays`, so that the module compiles. Done when the exports test (D14 type check), the D1 tests
   and the amended tests in `schedule-from-config.compose.test.ts` and
   `schedule-from-config.rate-changes.test.ts` pass.

2. **Past holidays in the remaining months**: `src/loans/schedule-input.ts`.
   - Export `firstPaymentMonthOnOrAfter(d, paymentDay)`. Add and export
     `lastPaymentMonthOnOrBefore(d, paymentDay)`: `monthIndex(d)`, less 1 when `d.day` is before that
     month's payment day (`payDay`, so short months work).
   - `paymentsPassed` uses them: `first` is the month of the first payment, `last` the last payment month
     on or before `asOf`, and the count is `max(0, last − first + 1)`. This is the T033 result.
   - Under `after_payment_holiday: "extend"`, subtract for each entry of `payment_holidays` the count
     `max(0, min(last, lastPaymentMonthOnOrBefore(to)) − max(first, firstPaymentMonthOnOrAfter(from)) + 1)`.
     Holidays do not overlap (config rule), so no payment day is subtracted twice. `kind` is not read.
   - `"keep-end"` and the `payment` form do not read the list. The order of checks, `term-ended` and the
     paid-off case stay as they are.
   - Dates are valid in a loan from config. For a date that `parseDay` rejects, throw a `TypeError` with a
     fixed message and no value from the loan, as for a missing `start_date`. Share one small helper with
     step 3.

   Done when E14–E16 (D11) and the approved `schedule-input.*.test.ts` files pass, and the table P test
   passes once it exists (Risk 1).

3. **Dated entries to rows**: new internal file `src/loans/dated-plan.ts`, not exported from `index.ts`.
   One function `datedEntries(loan, kind, asOf: Day)` returns `{ extras, holidays }` as T037
   `ExtraPayment[]` and `PaymentHoliday[]`. With `rowOne = rowOneMonth(loan, kind, asOf)`:
   - *Extra*: skip when `compareDays(date, asOf) <= 0`. Otherwise the row is
     `max(1, firstPaymentMonthOnOrAfter(date) − rowOne + 1)`. The `max` covers an extra before a later first
     payment (E5). Dates increase, so rows never decrease: when the row equals the last entry's row, add to
     it, else append.
   - *Sum*: with `MAX_EXTRA = ore(Number.MAX_SAFE_INTEGER)`, the new total is `MAX_EXTRA` when
     `greaterThan(total, subtract(MAX_EXTRA, amount))`, else `add(total, amount)`. Never add first, because
     core `add` throws above the safe range (E6).
   - *Holiday*: `fromRow = max(1, firstPaymentMonthOnOrAfter(from) − rowOne + 1)` and
     `toRow = lastPaymentMonthOnOrBefore(to) − rowOne + 1`. Drop the entry when `toRow < fromRow`. That covers
     a holiday that ended on or before `asOf` and one without a payment day. No loop over months or rows
     (D13).

   Only integers and core Money functions. The identifier `Date` may not appear in code (A16). Import config
   with `import type` only. Done when the file type-checks and lints; step 4 tests it.

4. **Composition**: `src/loans/schedule-from-config.ts`, steps 4–7 of the T040 composition table.
   - Pass `input.conventions.maxRows` as `cap` to `rowRatesFromSeries` for both forms. Today a `term` input
     stops at `termMonths`, so rows added by holidays would miss rate changes (E11, E12). The work still
     grows only with the size of the series.
   - Build `plan: SchedulePlan` from `changes`, `datedEntries(…)`, `loan.after_extra_payment` and
     `loan.after_payment_holiday`.
   - Call `plannedAmortisationSchedule(input.terms, plan, input.conventions)` or
     `plannedScheduleFromPayment(input.balance, input.annualRate, input.payment, input.feePerPayment, plan,
     input.conventions)`. Remove the unused rate-change imports here only; both functions stay public.
   - `stepsOf` is unchanged: it already stops at the number of rows built. The result has the four keys
     `rate`, `input`, `rateSteps` and `rows`.

   Done when all of `schedule-from-config.dated-plan.test.ts` passes (D1–D10, D11 E14–E16, D12–D14, D16).

5. **Properties, comments and the whole check**: the files above and the comment in
   `src/loans/index.ts` (no export changes). Update header comments that describe the T035 composition.
   Run `pnpm test -- src/loans`, then `pnpm check`. Fix a mismatch in the source, never in a test. Done when
   `pnpm check` passes.

## Files to touch
- `src/loans/types.ts`: the type of `LoanSchedule.rows`, comments.
- `src/loans/schedule-input.ts`: payment-month helpers; past holidays under `"extend"`.
- `src/loans/dated-plan.ts` (new, internal): dated entries to rows.
- `src/loans/schedule-from-config.ts`: the plan, the planned functions, the row cap of the rate lookup.
- `src/loans/index.ts`: comment only.
- `docs/tasks/T040-loans-dated-plan-schedule.md`, `docs/STATUS.md`: hand-off.

Not touched: `planned.ts`, `amortisation.ts`, `row-rates.ts`, SPEC files, tests, helpers and fixtures.

## Acceptance criteria
"Dated-plan test" is `src/loans/schedule-from-config.dated-plan.test.ts`. "Missing" means no test exists at
the tests gate commit (Risk 1).

- [ ] D1 No dated entries, same result under all option pairs; failures unchanged: met by steps 1 and 4,
      checked by the dated-plan test (D1)
- [ ] D2 Extra to row (E1, 2030-06-21 on row 7): met by steps 3 and 4, checked by the dated-plan test (D2)
- [ ] D3 `after_extra_payment` passed on (E1–E3): met by step 4, checked by the dated-plan test (D3)
- [ ] D4 Skipped extras, extra before a later first payment (E4, E5): met by step 3, checked by the
      dated-plan test (D4)
- [ ] D5 Sum above the safe range (E6): met by step 3, checked by the dated-plan test (D5)
- [ ] D6 Holiday to rows (E7, range without a payment day): met by step 3, checked by the dated-plan
      test (D6)
- [ ] D7 `after_payment_holiday` passed on (E8, E9): met by step 4, checked by the dated-plan test (D7)
- [ ] D8 Short months (E10): met by steps 2 and 3, checked by the dated-plan test (D8)
- [ ] D9 Rates past the original term (E11, E12): met by step 4, checked by the dated-plan test (D9)
- [ ] D10 Fixed payment under all option pairs (E13): met by step 4, checked by the dated-plan test (D10)
- [ ] D11 Past holidays: met by step 2. E14–E16 checked by the dated-plan test (D11). Table P and "same
      result with and without `payment_holidays`": missing, planned as
      `src/loans/schedule-input.past-holidays.test.ts`
- [ ] D12 Row cap and payment too low (E17): met by step 4, checked by the dated-plan test (D12)
- [ ] D13 Bounded work (E18): met by steps 3 and 4, checked by the dated-plan test (D13)
- [ ] D14 Type, composition and keys: met by steps 1 and 4, checked by
      `schedule-from-config.exports.test.ts` and the dated-plan test (D14)
- [ ] D15 Defaults equal `DEFAULT_SCHEDULE_PLAN`: holds already in code (T037, T038), no step needed; test
      missing
- [ ] D16 Exports, imports, source rules, no mutation: met by steps 2–5, checked by
      `amortisation.exports.test.ts` (A16, B16) and the dated-plan test (D16)
- [ ] D17 Only the listed approved tests amended: done in the tests phase. Steps 1–5 change no test; the
      runner's frozen-test check covers it
- [ ] D18 Property tests for every T040 invariant: met by steps 2–4, test missing, planned as
      `src/loans/schedule-from-config.dated-plan.properties.test.ts`

## Risks
1. **The tests phase is partial, but the tests gate was approved at the partial commit.** Table P (D11),
   D15 and D18 have no tests, so rolling forward, removal of past entries and remaining months would be
   untested money behaviour. Mitigation: finish the tests phase (`pnpm task unblock T040 tests`), approve
   the tests gate again, then run the plan phase again or approve this plan. [V: task file Progress and the
   files on the branch, read 2026-12-18]
2. **Two frozen lines do not survive step 1.** Both are for the tests phase to change, in a form that
   compiles and lints before and after step 1. No expected value changes.
   - `tests/helpers/schedule-from-config.ts`, `composeT035Reference`: it is declared to return
     `LoanSchedule` but returns T035 rows without the three new fields, so `tsc` rejects it once `rows` is
     planned. Declare the value type as `Omit<LoanSchedule, "rows"> & { readonly rows: readonly
     ScheduleRow[] }`. [L: derived from the types, not compiled; this role may not write a scratch copy]
   - `schedule-from-config.dated-plan.test.ts`, the cast in the 2030-06-21 test (D2): after step 1 it casts
     to the same type, which the lint rule `no-unnecessary-type-assertion` rejects. Pass the rows through a
     variable typed `readonly ScheduleRow[]` before the cast. [L: as above]
   - An implementer must not work around either one, for example by leaving `rows` as it is or adding a
     cast to the source.
3. **Stated rows not yet checked against the reference.** The amounts of E4–E6 and E10–E18 were worked out
   by hand. Mitigation: the scratch comparison in the task's next steps. If a stated row and the planned
   functions differ during implementation, stop and report a test dispute. [L]
4. **Month index off by one**, at a payment day on `asOf`, `from`, `to` or a short month's end. Mitigation:
   one pair of helpers for steps 2 and 3; E7, E10, E15 and table P are on these edges.
5. **A fixed payment with an extra that is never reached skips T037's early bound**, because `extras` is not
   empty. A schedule that can never end then runs to `max_schedule_rows`. The result is correct, and the SPEC
   bounds the work only for schedules that end early. No change here. [L: read in `planned.ts`]

## Check commands
- `pnpm check:fast` after each step; `pnpm check` before /end-session
- `pnpm test -- src/loans` for the module
- Baseline at the tests gate commit (2026-12-18): `pnpm typecheck` passes. `src/loans` has 136 failing
  tests, all in `schedule-from-config.*`: dated-plan 102, rate-changes 20, compose 9, rate-changes.properties
  3, exports 1, properties 1
