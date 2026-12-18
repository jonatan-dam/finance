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
From `src/loans/SPEC.md` § Acceptance criteria › Dated plan in the schedule from config (T040). Draft until
the spec gate. Examples E1–E18, table P and the table of approved tests to amend (D17) are in the SPEC.

- [ ] D1 No dated entries: for V1–V12 and Z1, Z2, Z3, Z12, `loanScheduleFromConfig` gives the same `rate`,
      `input`, `rateSteps` and rows as before T040, each row with `extra` 0, `capitalised` 0 and `holiday`
      null. The result is the same under all four pairs of `after_extra_payment` and
      `after_payment_holiday`. Failures Z4–Z11, Z13 and Z14 are unchanged.
- [ ] D2 Extra to row: E1 gives the stated rows for each of its three lists: an extra on a payment day,
      one the day after the previous payment day, and two that are added together. An extra dated
      2030-06-21 in the same loan is on row 7 and on no other row.
- [ ] D3 `after_extra_payment` is passed on: E1 and E2 (serial), E3 (annuity), both values.
- [ ] D4 Skipped extras: E4 gives the rows without the entries dated before and on `asOf`. An extra dated
      the day after `asOf` is on row 1. E5: an extra between `asOf` and a later first payment is on row 1.
- [ ] D5 Sum above the safe range: E6 gives the stated rows and throws nothing.
- [ ] D6 Holiday to rows: E7 gives the stated rows with `from` and `to` on payment days (both included).
      The range 2030-01-21 to 2030-02-19, which contains no payment day, gives the rows without a holiday.
- [ ] D7 `after_payment_holiday` is passed on: E8 gives the stated rows for both values. An extra whose row
      is a holiday row is applied there (E9, E13).
- [ ] D8 Short months: E10, with `payment_day` 31, puts the holiday on row 2 (2030-02-28) and the extra on
      row 4 (2030-04-30).
- [ ] D9 Rates past the original term: E11 and E12 give the stated interest and `rateSteps`, with a step on
      a row after `termMonths`.
- [ ] D10 Fixed payment: E13 gives the stated rows under all four option pairs.
- [ ] D11 Past holidays: every row of table P gives the stated `termMonths` or `term-ended` from
      `scheduleInputFromConfig`, for both kinds of holiday, and E14–E16 give the stated rows from
      `loanScheduleFromConfig`. Under `"keep-end"`, and for the `payment` form, `scheduleInputFromConfig`
      gives the same result with and without `payment_holidays`.
- [ ] D12 Row cap and fixed payment that is too low: E17 gives the stated errors.
- [ ] D13 Bounded work: E18 gives the stated rows within the default test timeout, with
      `max_schedule_rows` 1 000 000 000.
- [ ] D14 Type and composition: `LoanSchedule["rows"]` is exactly `readonly PlannedScheduleRow[]`. For
      E1–E16, `rows` deep-equals the planned function that `input.kind` names, called with the plan of step
      5. The result has exactly the keys `rate`, `input`, `rateSteps` and `rows`.
- [ ] D15 Defaults: a loan parsed by `parseConfig` without the four T038 fields has `after_extra_payment`
      equal to `DEFAULT_SCHEDULE_PLAN.afterExtra` and `after_payment_holiday` equal to
      `DEFAULT_SCHEDULE_PLAN.afterHoliday`.
- [ ] D16 Exports and imports: the runtime and type export lists of B16 and the import rules of N10 pass
      unchanged. The rest of A16 (no `Date`, no `Math.random`, no floating point on money, no rate literal)
      holds for the new code. `loanScheduleFromConfig` and `scheduleInputFromConfig` do not mutate the loan
      or its lists, and accept the frozen lists that config returns.
- [ ] D17 Approved tests: the tests phase changes only the approved tests in the SPEC's table, and only as
      stated. If any other approved test fails, the tests phase stops and reports it.
- [ ] D18 Property tests (fast-check) check every T040 invariant of the SPEC over the loans, series and
      dates of K18, with 0–4 extras and 0–4 holidays per loan that config accepts (dates from 24 months
      before `asOf` to 24 months after the last payment day of the term, or after `asOf` for the `payment`
      form; ranges of 1 day to 8 months, both kinds; amounts from 1 to 2 × balance + 1), under all four
      option pairs.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement (session 2), done. All plan steps are implemented.
- **Done:** plan step 1, the last one left: `LoanSchedule.rows` is `readonly PlannedScheduleRow[]`, with its
  comment and the file header mentioning T040 (D14). Commit "T040: schedule rows from config are planned
  rows". No test, helper or fixture was changed.
- **Next step:** the review phase, started by the runner.
- **Failing checks:** none. The full `pnpm check` passes (2026-12-18).
- **Files changed:** `src/loans/types.ts`, this file, `docs/STATUS.md`.

### Earlier: tests phase, session 2
- **Phase and state:** tests (session 2), done; awaits the tests gate. The behaviour was implemented before
  these tests, so the new tests pass (skill step 1a); no stub, `index.ts` or `types.ts` was changed.
- **Done** (commit "T040: hand-off tests"):
  - Both test disputes are resolved by typing only; no expected value changed. In an in-memory compile of
    the whole project with `LoanSchedule.rows` as `readonly PlannedScheduleRow[]`, there are no type errors.
    Lint was run only with the current type [L: passes after the change too].
  - `src/loans/schedule-from-config.dated-plan.test.ts`: new D15 test; D14 now also has E14 and E15 under
    `"extend"`, and E16. Passes.
  - `src/loans/schedule-input.past-holidays.test.ts` (new): D11, table P under both options and both kinds;
    the same result with and without holidays under `"keep-end"` and for the `payment` form; D16 for
    `scheduleInputFromConfig`. Passes.
  - `src/loans/schedule-from-config.dated-plan.properties.test.ts` (new): D18, every T040 invariant, and a
    guard that the generated cases contain extras, both holiday kinds and rate changes. Passes.
  - `tests/helpers/dated-plan-cases.ts` (new): the generators for D18.
  - The stated rows of E1–E18 agree with the code, and E1–E16 also with `composeReference`.
- **Next step:** the tests gate, `pnpm task approve T040 tests`. Then implement: in `src/loans/types.ts`, make
  `LoanSchedule.rows` `readonly PlannedScheduleRow[]`, mention T040 in its comment and the file header, and
  run `pnpm check`.
- **Failing checks:** `pnpm test`: 1 of 6203 fails, `schedule-from-config.exports.test.ts` > "LoanSchedule has
  the rate, the input, the rows and (T035) rateSteps" (D14), because `types.ts` still has `ScheduleRow[]`.
  Expected until the implement step above. Type check, lint, format of the changed folders and
  `pnpm fixtures:check` pass. The full `pnpm check` was not run.
- **Not checked:** that the new tests catch deliberately introduced bugs (this role may not edit the code).
- **Files changed:** the four files above, `tests/helpers/schedule-from-config.ts`, this file,
  `docs/STATUS.md`.

### Earlier: implement phase, session 1
- **Phase and state:** implement, blocked by two frozen typing lines (both since resolved). All behaviour of the
  plan is implemented and committed. The type of `LoanSchedule.rows` (plan step 1, D14) is NOT changed yet.

Resolved dispute 1: tests/helpers/schedule-from-config.ts > composeT035Reference: it is declared to return `LoanSchedule` but returns T035 rows without `extra`, `capitalised` and `holiday`, so `tsc` fails (TS2322, line 216) when `rows` is `readonly PlannedScheduleRow[]`, the type the SPEC requires (D14).
Resolved dispute 2: src/loans/schedule-from-config.dated-plan.test.ts > an extra dated 2030-06-21 is on row 7 and on no other row: with the SPEC's row type the cast does not change the type, so lint fails (`no-unnecessary-type-assertion`, line 153).

- **Done:** plan steps 2–4 and the comments of step 5, commit "T040: apply dated extras and holidays in the
  schedule from config". The type change was tried on 2026-12-18 and undone: all 6121 tests passed with it,
  but the two lines above failed type check and lint, so the commit hook rejects it.
- **Next step (tests, session 2):** `pnpm task unblock T040 tests` if the runner did not send the task back.
  Fix both lines in a form that passes before and after the type change:
  1. `composeT035Reference`: declare the value type as
     `Omit<LoanSchedule, "rows"> & { readonly rows: readonly ScheduleRow[] }` [L: not compiled].
  2. The 2030-06-21 test: pass the rows through a variable typed `readonly ScheduleRow[]` before the cast
     [L: not linted].
  3. Write the missing tests, steps 2–4 under "Earlier: tests phase": table P (D11), D15 and D18. These
     tests will now run against existing code, so a failure is a finding, not an expected failure.
- **Then (implement):** in `src/loans/types.ts`, make `LoanSchedule.rows` `readonly PlannedScheduleRow[]` and
  mention T040 in its comment and the file header. Run `pnpm check`.
- **Failing checks:** `pnpm test`: 1 of 6121 fails, `schedule-from-config.exports.test.ts` > "LoanSchedule
  has the rate, the input, the rows and (T035) rateSteps"; the type change fixes it. Type check and lint
  pass as committed. The full `pnpm check` was not run.
- **Not tested:** table P (the remaining months with past holidays beyond E14–E16), D15 and D18.
- **Files changed:** `src/loans/dated-plan.ts` (new), `src/loans/schedule-input.ts`,
  `src/loans/schedule-from-config.ts`, `src/loans/index.ts`, this file, `docs/STATUS.md`.

### Earlier: tests phase
- **Phase and state (tests, session 1, partial):** the tests phase is NOT finished. Done:
  - D17 amendments: `schedule-from-config.compose.test.ts` (N6 rows, Z1/Z2/Z3 first rows, Z12),
    `schedule-from-config.rate-changes.test.ts` (V1, V2, V5–V10 whole rows, K14, V11),
    `schedule-from-config.rate-changes.properties.test.ts` (single-rate result planned),
    `schedule-from-config.exports.test.ts` (Omit check with `readonly PlannedScheduleRow[]`),
    `tests/helpers/schedule-from-config.ts` (`composeReference` follows T040; the T035 one is kept as
    `composeT035Reference` for D1). Expected rows wrapped in `planned`; no amount changed. They fail now
    because the rows lack `extra`, `capitalised` and `holiday`.
  - New `tests/helpers/dated-plan-reference.ts` (payment days one by one, row bound, Date rules plan,
    remaining months with past holidays) and `tests/helpers/dated-plan.ts` (loans C, AC(r, n), CH).
  - New `src/loans/schedule-from-config.dated-plan.test.ts`: D1 (V1–V12, Z2, Z3 × four option pairs;
    failures Z4–Z11, Z13, Z14), D2–D10, D11 (E14–E16), D12, D13, D14, D16. They fail on missing planned
    fields or on the ignored entries. The D1 failure tests and nothing else pass by design (unchanged
    behaviour).
- **Decision [U]:** `types.ts` is NOT changed. Changing `LoanSchedule.rows` to `PlannedScheduleRow[]`
  breaks `pnpm typecheck` in `schedule-from-config.ts`, which this role may not edit. The exports test
  checks the new `rows` type with `tests/helpers/type-check.ts` at test time, so it fails until the
  implementer changes `types.ts`. One cast in the dated-plan test reads `extra` for the same reason.
- **Next step (tests, session 2):**
  1. Check every stated E row list against `composeReference` (which uses the approved T037 planned
     functions) with a scratch run. E1–E13, E17 and E18 should agree. E14–E16 should agree once the
     remaining months follow T040; checked by hand in session 1. If one differs, stop and report it.
  2. Write `src/loans/schedule-input.past-holidays.test.ts`: table P under both options and both kinds,
     and the same result with and without `payment_holidays` under `"keep-end"` and for the `payment`
     form (D11).
  3. D15 test: `parseConfig` on `fixtures/config/valid.json` gives `after_extra_payment` and
     `after_payment_holiday` equal to `DEFAULT_SCHEDULE_PLAN.afterExtra` and `.afterHoliday`.
  4. D18: `src/loans/schedule-from-config.dated-plan.properties.test.ts`. Copy the K18 generators from
     `schedule-from-config.rate-changes.properties.test.ts` into a helper, because the approved file may
     not change beyond D17. Add 0–4 extras and 0–4 holidays, and test every T040 invariant (composition =
     `composeReference`, T037 row invariants, holiday and extra rows, removal invariants, no dated
     entries, remaining months, rolling forward, no plan fields in errors, purity).
  5. Check that only the D17 tests and the new tests fail in `pnpm test -- src/loans`, and run
     `pnpm fixtures:check`. The last full run had 136 failures, not yet sorted by file.
- **Failing checks:** the new and amended tests (expected). `pnpm typecheck` passes.

### Earlier: spec phase
- **Phase and state:** spec, done; awaits the spec gate.
- **Done:** interview answered (one round, four questions). `src/loans/SPEC.md`: new § Dated plan in the
  schedule from config with criteria D1–D18, invariants, examples E1–E18 and table P; notes for T033–T037
  amended. `src/config/SPEC.md`: T038 notes amended. Commit "T040: hand-off spec".
- **Next step:** the spec gate, `pnpm task approve T040 spec`; then the tests phase, which also amends the
  approved tests in the SPEC's D17 table.
- **Failing checks:** none (no check was run; only documents changed).
- **Files changed:** `src/loans/SPEC.md`, `src/config/SPEC.md`, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Module `loans`, type feature, risk money: inferred from the title and the follow-up line in
  `docs/STATUS.md`, not asked [U].
- No new dependency (`allow_deps: false`), no new config option (T038 already added the fields), no new
  public fact and no new export [U: decision].
- The date rules come from `src/config/SPEC.md` § Dated extra payments and payment holidays, "Meaning"
  [V: that section].
- Out of scope: planner and planner-web using the result, store reads, row dates and day-count
  interest [U].

Decided at the spec interview (2026-12-18) [U: decision]:
- Under `extend`, past payment days inside a configured holiday do not use up the term. Past holidays stay
  in config. `keep-end`, the `payment` form and loans without holidays do not change. This amends T033 and
  the T038 "Meaning" note.
- `LoanSchedule.rows` is always `readonly PlannedScheduleRow[]`. The approved tests to amend are listed in
  the SPEC (D17).
- Entries without effect are not reported, and the plan is not returned.
- After a past extra under `keep-payment`, the next balance entry spreads the loan over the full remaining
  term. Accepted and documented with a workaround; no new config field.

Spec-writer's choices, not asked; they can be rejected at the gate [U]:
- An extra dated between `asOf` and a later first payment goes with row 1. The forecast then slightly
  overstates interest (E5).
- A sum of extras above the safe-integer limit is limited to `Number.MAX_SAFE_INTEGER`. The rows are the
  same as for the exact sum, because an extra is capped at the remaining balance [L, derived from T037].
- Rows past the original term get their rate by the T035 rules. Today the lookup stops at `termMonths`
  [V: `src/loans/schedule-from-config.ts`, read 2026-12-18]. `rowRatesFromSeries` works by period
  boundaries, so a limit of `maxRows` for both forms does not grow the work [L].
- Plan phase: dated entries are mapped to rows by month arithmetic in a new internal file
  `src/loans/dated-plan.ts`. The payment-month helpers stay in `schedule-input.ts`, shared with the count of
  past holidays. `planned.ts` and `row-rates.ts` do not change [U: decision].
- Implement phase: the behaviour was implemented before the row type (plan step 1 last), because the commit
  hook rejects the type change until the two disputed lines change [U: decision].
- Plan phase: a dated entry with an invalid date (config rejects it) throws a `TypeError` without values,
  as for a missing `start_date` [U: decision].
- E1–E3 and E7–E9 reuse the rows of approved T037 examples. The other example amounts were worked out by
  hand, not by a program [L]; the tests phase checks them against the independent reference functions. If
  one differs, it stops and reports it.
