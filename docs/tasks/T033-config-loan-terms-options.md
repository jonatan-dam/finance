---
id: T033
title: "Config: map loans to loan terms and add the schedule options"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#config-options
allow_deps: false
paths: []
created: 2026-12-16
---
## Goal

Add the two per-loan schedule options that `src/loans/SPEC.md` (§ Config options, T012) defines to the
`src/config` SPEC, schema, types and `config/example.json` (synthetic values):
`loans[].interest_rounding` (default `"half-away-from-zero"`) and `loans[].max_schedule_rows` (integer
≥ 1, default 1200).

Add a pure function in `src/loans` that maps one configured loan to what the schedule functions need:
`LoanTerms` and `LoanConventions`, or the fixed payment for a loan configured with
`monthly_payment_ore`. The caller passes the current balance, the resolved yearly rate and an "as of"
date; the remaining months follow from `term_months`, `start_date` and that date. The spec phase covers
both `src/config/SPEC.md` and `src/loans/SPEC.md` (the mapping is listed there as out of scope today).

## Acceptance criteria (copied from the approved SPEC section)
Config (`src/config/SPEC.md` § Loan schedule options). Every case starts from
`fixtures/config/valid.json`, which does not change:

- [ ] LO1 A loan without the two options loads, and the returned loan has `interest_rounding`
      `"half-away-from-zero"` and `max_schedule_rows` `1200`. This holds for every loan in the list.
- [ ] LO2 `interest_rounding` accepts `"half-away-from-zero"`, `"half-even"`, `"floor"`, `"ceil"` and
      `"toward-zero"`, each returned unchanged. It rejects `"round"`, `"Floor"`, `""`, `1` and `null` at
      `loans[0].interest_rounding`.
- [ ] LO3 `max_schedule_rows` accepts `1`, `600`, `1200` and `1000000`, each returned unchanged. It
      rejects `0`, `-1`, `2.5`, `"600"`, `null` and `2**53` at `loans[0].max_schedule_rows`.
- [ ] LO4 A serial loan with `monthly_payment_ore` and without any one of `principal_ore`, `term_months`
      or `start_date`, or without all three, gives exactly one issue, `invalid-schema` at `loans[0]`. A
      serial loan with all three loads with and without `monthly_payment_ore`. An annuity with only
      `monthly_payment_ore` still loads.
- [ ] LO5 No rule links the term and the cap: `term_months: 1300` without `max_schedule_rows`, and
      `term_months: 120` with `max_schedule_rows: 1`, both load.
- [ ] LO6 An unknown key next to the options, `loans[0].interest_rounding_mode`, gives `invalid-schema` at
      that path. The new problems are reported together: `interest_rounding: "round"` and
      `max_schedule_rows: 0` on one loan give at least those two issues.
- [ ] LO7 No issue `message` contains a value from the new fields. Checked with
      `interest_rounding: "zz-distinct-mode-zz"` and `max_schedule_rows: 987654.5`.
- [ ] LO8 `LoanConfig.interest_rounding` is core's `RoundingMode` and `LoanConfig.max_schedule_rows` is
      `number`, both required in the returned type (type-level test).
- [ ] LO9 `config/example.json` carries both options, with synthetic values, on one loan and neither on
      another, and loads with `ok: true`. The approved config tests pass unchanged.

Loans (`src/loans/SPEC.md` § Schedule input from config; examples Y and table R are in its Synthetic
examples, the invariants in its Invariants):

- [ ] M1 Form: an annuity with `monthly_payment_ore` gives `payment`, with or without `principal_ore`,
      `term_months` and `start_date`; an annuity without it gives `term`; a serial loan gives `term`,
      with or without `monthly_payment_ore` (Y1–Y4).
- [ ] M2 Fields: every field of both results comes from the source named in the Mapping rules. The fee is
      not added to or subtracted from `payment` (Y1, Y2).
- [ ] M3 `principal_ore` has no effect: changing it, also to less than `balance`, gives an equal result.
- [ ] M4 Conventions: `interest_rounding: "floor"` with `max_schedule_rows: 600` gives
      `{ interestRounding: "floor", maxRows: 600 }`, for both kinds. A loan parsed by `parseConfig`
      without the two options gives conventions equal to `DEFAULT_LOAN_CONVENTIONS`.
- [ ] M5 Remaining months: every row of table R gives the stated result, with `balance` 100 000.
- [ ] M6 A payment on `asOf` counts as made: the day before a payment day gives one month more than the
      payment day itself (R2 and R3, R5 and R6).
- [ ] M7 `payment_day` 29–31 falls on the last day of a shorter month, leap years included (R11–R17).
- [ ] M8 `asOf` before `start_date`, and between `start_date` and the first payment, gives `termMonths`
      equal to `term_months` (R1, R2, R9).
- [ ] M9 Every payment day has passed (R8): `balance` 100 000 gives `term-ended`. `balance` 0 gives `ok`
      with `termMonths` 1, and `amortisationSchedule` on that result gives `ok` with no rows. The same
      `asOf` and dates on an annuity with `monthly_payment_ore` give `ok` with kind `payment`.
- [ ] M10 Validation: `balance` −1 and 1.5 (cast), an `annualRate` of `parsePercent("-1")`, and `asOf` as
      `""`, `"2026-02-30"`, `"2027-02-29"`, `"2026-13-01"`, `"2026-00-10"`, `"2026-1-5"`,
      `"2026-01-05T00:00:00Z"` and `" 2026-01-05"` each give `invalid-input` with the right `field`, for
      a `term` loan and for a `payment` loan. With all three invalid the field is `balance`; with the
      last two invalid it is `annualRate`. Invalid input is reported before `term-ended`.
- [ ] M11 Thrown errors: an `annualRate` of `{}` cast to `Rate` throws `TypeError`. A serial loan and an
      annuity without `monthly_payment_ore`, each without `term_months` or without `start_date`, throw
      `TypeError`, and the message contains neither the loan's `id` nor its `nickname`.
- [ ] M12 No cap check: remaining months above `max_schedule_rows` still give `ok`, and
      `amortisationSchedule` on that result gives `invalid-terms` `termMonths` (Y5).
- [ ] M13 `src/loans/index.ts` exports `scheduleInputFromConfig` and the types `ScheduleInput` and
      `ScheduleInputError` besides the Amortisation names of A16, and nothing else. The module imports
      only `src/core/index.ts` and, as types only, `src/config/index.ts`. The rest of A16 (no `Date`, no
      `Math.random`, no floating point on money, no rate literal) holds for the mapping too. The tests
      phase changes the two approved A16 tests (runtime exports, allowed imports) to match, and no other
      approved loans test.
- [ ] M14 Property tests (fast-check) check every T033 invariant over generated loans:
      `start_date` and `asOf` in 2000–2060, `payment_day` 1–31, `term_months` 1–600, balance 0–10¹⁰ øre,
      rate 0–30 % in steps of 0.01 %, both kinds of loan, with and without `monthly_payment_ore`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests, written and committed ("T033: hand-off tests"). One leftover must be removed
  by hand before the runner accepts the phase, see "Next step". Three later tests sessions compared the
  tests with LO1–LO9, M1–M14 and the invariants, ran the tests again with the same result, and found no
  gap. They changed no test and no stub. Another tests session is not needed; only the leftover blocks.
- **Done:** interface stubs and tests for every criterion:
  - `src/config/config.loan-options.test.ts`: LO1–LO7, LO9. Fails because the schema does not know the two
    options, accepts a serial loan without its term set, and the example does not carry the options.
  - `src/config/config.loan-options-types.test.ts`: LO8, compiled at test time. Fails because the stub
    fields are optional.
  - `src/config/config.loan-options.properties.test.ts`: the three T033 property invariants. Same causes.
  - `src/loans/schedule-input.mapping.test.ts`: M1–M4, M12, Y1–Y5. Fails with "not implemented".
  - `src/loans/schedule-input.months.test.ts`: M5–M9, table R. Fails with "not implemented".
  - `src/loans/schedule-input.validation.test.ts`: M10, M11. Fails with "not implemented" (M11: an `Error`
    and not a `TypeError`).
  - `src/loans/schedule-input.properties.test.ts`: M14, every loans invariant of T033. Fails with "not
    implemented".
  - `src/loans/schedule-input.exports.test.ts`: M13, types and signature. Static; passes against the stubs.
  - `src/loans/amortisation.exports.test.ts`: the two A16 tests amended as M13 says (runtime exports,
    allowed imports). Static; they pass against the stubs. No other approved test changed.
  - Helpers: `tests/helpers/schedule-input.ts` (loans S, P and A, reference dates) and
    `tests/helpers/type-check.ts`.
- **Next step:**
  1. The owner runs `rm -r .vitest` in the repository. A JSON test report of the first tests session is
     there; it is untracked and not ignored, and the guard does not let this role delete it. Until then the
     runner reports an unclean tree and `pnpm public:check` fails on that file only.
  2. The owner reviews the tests and approves with `pnpm task approve T033 tests`, then the plan phase.
  3. The plan covers: both fields of `LoanConfig` become required (remove the stub note), the schema, the
     serial rule (one issue), `config/example.json` (both options on one loan, none on the other), and the
     stub in `src/loans/index.ts` replaced by a re-export.
- **Failing checks:** `pnpm test`: 164 tests in 7 files fail, all new and all as intended; the other 5161
  pass. `pnpm public:check`: 24 findings, all in `.vitest/`. Type check, lint, format and
  `pnpm fixtures:check` pass.
- **Files changed:** the files above, `src/config/types.ts`, `src/loans/index.ts`, `src/loans/types.ts`,
  `docs/tasks/T033-config-loan-terms-options.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The mapping lives in `src/loans`; `src/config` stays schema and loading only [U: decision, task
  interview 2026-12-16].
- Remaining months = `term_months` minus the payment days passed from the first payment up to and
  including the "as of" date. The first payment is the first payment day on or after `start_date`. This
  replaces the whole-months rule of the task interview, which ignored `payment_day`. The date is an
  argument; no clock is read [U: decision, spec interview 2026-12-16].
- The caller passes the current balance and the resolved rate. The mapping reads no facts and does not
  look up `rate.fact_prefix` [U: decision, task interview].
- Option names, types and defaults come from the loans SPEC § Config options [V: `src/loans/SPEC.md`].
- Risk is `money`: the mapping carries amounts and rates into the schedule [U].
- Decided in the spec interview 2026-12-16 [U: decision]:
  - A payment on the "as of" date counts as made. A date before the first payment gives the full term.
  - No month left with a balance above 0 is the error `term-ended`; with balance 0 the schedule is empty.
  - An annuity with `monthly_payment_ore` uses the fixed payment; a serial loan always uses the term.
    Config rejects a serial loan without the full term set, which is stricter than before T033.
  - `monthly_payment_ore` excludes the fee.
  - Config has no rule between `term_months` and `max_schedule_rows`; the schedule function reports it.
- Chosen by the spec-writer, to confirm at the spec gate [U]:
  - `payment_day` 29–31 falls on the last day of a shorter month.
  - `principal_ore` is not used by the mapping; the balance argument replaces it.
  - One function, `scheduleInputFromConfig`, returns a `term` or a `payment` variant and builds no
    schedule.
  - A loan that config would reject throws `TypeError`; bad arguments give `invalid-input`.
  - `src/loans` imports `src/config/index.ts` as types only. The month rules stay internal to `src/loans`
    until core § Dates exists.
- The tests phase must change two approved A16 tests in `src/loans/amortisation.exports.test.ts` (runtime
  exports, allowed imports), because the module gets a new export and a type import (criterion M13).
- Decided in the tests phase [U: decision]:
  - The two new `LoanConfig` fields are optional in the stub only, because the type check would fail while
    the schema does not fill them in. LO8 fails until they are required.
  - Config rejection tests first check that valid options load. Otherwise the "unknown key" issue at the
    same path would make them pass before the implementation.
  - "As types only" (M13) means a whole `import type { … }` statement. An inline `import { type X }` still
    loads the module at run time, so the test rejects it.
  - Cases added from the SPEC rules beyond the criteria's lists: balance `NaN` and `2**53`; `asOf`
    2100-02-29, 2026-04-31, 2026-01-00, a trailing line break, `null` and a number.
- Open [?], not blocking: whether a balance dated on a payment day already reflects that payment, and
  whether a lender keeps the term after an extra payment on a serial loan.
- Out of scope: rate changes within a schedule, extra payments and payment holidays, row dates and
  day-count interest, and wiring the mapping into a caller [U].
