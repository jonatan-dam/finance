---
id: T037
title: "Loans: extra payments and payment holidays"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#extra-payments-and-payment-holidays
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal

Let a loan schedule include planned extra (one-off) principal payments and payment holidays. An extra
payment reduces the balance on a given row; a payment holiday skips the principal part (or the whole
payment) for given rows while interest still accrues. The spec phase writes the new section in
`src/loans/SPEC.md`, decides what an annuity and a serial loan keep after an extra payment (term or
payment) and how interest during a holiday is handled, and moves "extra payments and payment holidays"
out of the out-of-scope lists.

## Acceptance criteria (copied from the approved SPEC section)
Copied from `src/loans/SPEC.md` § Acceptance criteria, Extra payments and payment holidays (T037);
draft, awaiting spec gate. Examples H1–H17 are in the SPEC's Synthetic examples.

- [ ] B1 Empty plan: with `DEFAULT_SCHEDULE_PLAN`, under either `afterExtra` and either `afterHoliday`,
      both planned functions give the result of `amortisationSchedule` or `scheduleFromPayment` for the
      same other arguments. Each row has `extra` 0, `capitalised` 0 and `holiday` null, and is otherwise
      deep-equal; failures are equal. With `changes` only, they give the T035 functions' result in the
      same way (H1 and the property test).
- [ ] B2 Row identities: on every row of H2–H15, `payment = interest + principal`,
      `interest + capitalised = monthlyInterest(opening balance, rate of the row, interestRounding)`,
      `balanceAfter = opening balance − principal − extra + capitalised`, and `fee = feePerPayment`,
      holiday rows included (H9).
- [ ] B3 Extra, `keep-term`: H2 (annuity: new payment 200 from row 2) and H5 (serial: parts 50 000 over
      rows 7–12) give the stated rows.
- [ ] B4 Extra, `keep-payment`: H3 (annuity ends at row 2) and H6 (serial ends at row 9) give the stated
      rows. A fixed payment ignores the option: H11 gives the same rows under both options.
- [ ] B5 Extra cap and unreached rows: H4 caps the extra at the remaining balance and ends at row 2. An
      extra on row 4 of the same loan, which ends at row 3, has no effect.
- [ ] B6 Principal holiday: H7 (`extend`: 3 rows, payment 50 751 computed at row 2 over 2 rows) and H8 (`keep-end`:
      2 rows, payment 101 000) give the stated rows; holiday rows pay the interest and no principal.
- [ ] B7 Full holiday: H9 (serial, fee charged on holiday rows, interest added and charged interest on
      later rows) and H10 (fixed payment) give the stated rows.
- [ ] B8 Rates and holidays: H12 computes the annuity payment at the first regular row with that row's
      rate (50 000 at 0 %, not X4's 50 751).
- [ ] B9 `keep-end` over the last term row: H13 gives 4 rows, with all of the balance paid on row 4. Under
      `extend` the same plan gives 5 rows.
- [ ] B10 Row cap: H14 gives `invalid-terms` `termMonths` with `maxRows` 3 and the stated 4 rows with
      `maxRows` 4. A fixed payment whose holidays push it past `maxRows` gives `payment-too-low` (X8 with
      holiday `{2, 2, "principal"}` and `maxRows` 4).
- [ ] B11 Extra on a holiday row: H15 gives the stated rows.
- [ ] B12 Validation: every case of H16 gives `invalid-terms` with the stated field, in the stated order
      (the Amortisation table, then `changes`, extras, holidays, `afterExtra`, `afterHoliday`). A zero
      balance with an invalid plan still fails.
- [ ] B13 Thrown errors: every case of H17 throws `TypeError` from both planned functions.
- [ ] B14 Bounded work: X16 with holidays `[{5, 6, "principal"}]` and `maxRows` 1 000 000 000 gives
      `payment-too-low` within the default test timeout. X8 with holiday
      `{fromRow: 10, toRow: Number.MAX_SAFE_INTEGER, kind: "full"}` gives X8's rows (with the three new
      fields) within the timeout. The same holiday from row 4 on X3's terms gives X3's rows.
- [ ] B15 `DEFAULT_SCHEDULE_PLAN` deep-equals `{ changes: [], extras: [], holidays: [], afterExtra:
      "keep-term", afterHoliday: "extend" }`. The object and its three arrays are frozen
      (`Object.isFrozen`). The planned functions do not mutate `terms`, the plan or its arrays.
- [ ] B16 `src/loans/index.ts` exports `plannedAmortisationSchedule`, `plannedScheduleFromPayment`,
      `DEFAULT_SCHEDULE_PLAN` and the types `ExtraPayment`, `HolidayKind`, `PaymentHoliday`,
      `AfterExtra`, `AfterHoliday`, `SchedulePlan` and `PlannedScheduleRow`, besides the names of A16,
      M13, N10 and K17, and nothing else. Imports stay as in N10. The rest of A16 (no `Date`, no
      `Math.random`, no floating point on money, no rate literal) holds for the new code. The tests phase
      changes only the approved runtime export list test to match. If any other approved test fails, it
      stops and reports it.
- [ ] B17 Property tests (fast-check) check every T037 invariant below over the terms of A15 and the
      fixed payments of the T012 properties, with plans of 0–3 changes, 0–3 extras (rows 1 to
      `termMonths` + 2, amounts 1 to 2 × principal + 1) and 0–3 holidays (1–6 rows each, from rows 1 to
      `termMonths` + 2, both kinds), under all four option pairs, with `maxRows` up to 1 200.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests, done; awaiting the tests gate. No implementation code existed (step 1a does
  not apply), so interface stubs were written. (Spec phase done earlier: commit "T037: hand-off spec".)
- **Done:** commit "T037: hand-off tests".
  - Stubs: `src/loans/types.ts` adds the seven T037 types exactly as the SPEC; `src/loans/index.ts`
    exports them, plus `plannedAmortisationSchedule` and `plannedScheduleFromPayment` (throw "not
    implemented") and `DEFAULT_SCHEDULE_PLAN` as `{} as SchedulePlan` (a stub value, so B15 fails until
    the implement phase sets the frozen SPEC value). The implement phase replaces the stubs with
    re-exports.
  - H values checked: a row-by-row reference of the Plan rules (`tests/helpers/planned.ts`) reproduces
    every stated value of H2–H15, the B10 fixed-payment case, the § Invariants counter-example and the
    totals 67 500, 63 000 and 79 568. On empty and changes-only plans it also matches the approved
    T012/T035 functions over the B17 generators. No stated value was wrong.
  - `src/loans/amortisation.planned.test.ts`: B1 (H1; X1–X15 under all four option pairs), B2 (row
    identities on H2–H15), B3 (H2, H5, keep-term counter-example), B4 (H3, H6, H11 under all pairs), B5
    (H4, cap on a fixed payment), B6 (H7, H8), B7 (H9 with totals, H10), B8 (H12), B9 (H13), B10 (H14
    with maxRows 3 and 4, X8 + holiday with maxRows 4 and 5), B11 (H15), B12 (every H16 case for both
    functions, order cases, zero balance, accepted plans), B13 (H17 for both functions), B14, B15
    (frozen inputs not mutated). Fails with "not implemented"; B13 expects `TypeError` and gets the
    stub's `Error`.
  - `src/loans/amortisation.planned.properties.test.ts`: B17, one property per T037 invariant, plus
    equality with the reference. Fails with "not implemented".
  - `src/loans/amortisation.planned.exports.test.ts`: B16 types and signatures (type checker; these pass
    against the stubs by design, as for A16/N10/K17) and B15 value and freezing (fail on the stub `{}`).
  - `src/loans/amortisation.exports.test.ts` (approved; amended only as B16 allows): the runtime export
    list gains the three new names. Passes.
  - Helpers `tests/helpers/planned.ts` (reference, row builder, plan conversion) and
    `tests/helpers/planned-examples.ts` (H2–H15 rows). No new fixture or golden file.
- **Next step:** owner runs `pnpm task approve T037 tests` (or `pnpm task reject T037 tests "<reason>"`);
  then the plan phase.
- **Failing checks:** `pnpm vitest run src/loans`: 187 failures, all in the three new files and all
  expected (stubs). `pnpm typecheck`, lint and biome on the changed files, `fixtures:check`,
  `secrets:scan` and `public:check` pass. The 20 approved loans test files pass.
- **Files changed:** `src/loans/types.ts`, `src/loans/index.ts`, `src/loans/amortisation.exports.test.ts`,
  `src/loans/amortisation.planned.test.ts`, `src/loans/amortisation.planned.properties.test.ts`,
  `src/loans/amortisation.planned.exports.test.ts`, `tests/helpers/planned.ts`,
  `tests/helpers/planned-examples.ts`, `docs/tasks/T037-loans-extra-payments-holidays.md`,
  `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Module `loans`, type feature, risk money: the task changes amounts in a schedule. Inferred from the
  title and the SPEC out-of-scope list, not asked [U].
- No new dependency (`allow_deps: false`) [U].
- The SPEC anchor `#extra-payments-and-payment-holidays` is new; the spec phase creates the section [U].
- Whether a lender keeps the term or the payment after an extra payment is an open question in the SPEC
  (Schedule input from config, T033) [?]; the spec phase picks a default and keeps it open.
- Whether interest during a payment holiday is paid, added to the balance, or deferred is unknown [?];
  the spec phase states the choice and lists it under Open questions.
- Row dates and day-count interest stay out of scope (separate follow-up after core dates) [L].

Spec phase (2026-12-17), decided by the owner in the spec interview unless stated:
- Scope: row-number functions only (`plannedAmortisationSchedule`, `plannedScheduleFromPayment`, a
  `SchedulePlan` that also carries T035's `changes`). Dated extras and holidays in `loans[]` config and in
  `loanScheduleFromConfig` are a follow-up task.
- After an extra payment, a loan with a term follows the per-call option `afterExtra`, default
  `keep-term`: an annuity gets a new, lower payment and a serial loan gets new, smaller parts. With
  `keep-payment` the term gets shorter. A fixed payment always keeps its payment. Lender practice [?].
- Holidays come in two kinds: `principal` (interest and fee paid, no principal) and `full` (fee only,
  interest added to the balance). Deferred interest is out of scope. Lender practice [?].
- After a holiday, a loan with a term follows the per-call option `afterHoliday`, default `extend`
  (holiday rows don't count toward the term). With `keep-end`, the later rows pay more. Lender practice [?].
- The fee is charged on holiday rows. An extra above the remaining balance is capped and ends the
  schedule. Extras and holidays on rows the schedule does not reach are ignored.
- New row type `PlannedScheduleRow` (`ScheduleRow` plus `extra`, `capitalised`, `holiday`), returned only
  by the new functions. `ScheduleRow`, `LoanSchedule` and the existing functions are unchanged.
- Spec-writer's choices, not asked [U]:
  - A `principal` holiday under `extend` does not recompute the payment (no øre drift, as T035 W4).
  - Under `keep-end`, a holiday that covers row `termMonths` or later is not an error. The first regular
    row after it pays the whole balance (H13).
  - Going past `maxRows` is `invalid-terms` `termMonths` for a loan with a term and `payment-too-low` for
    a fixed payment; `LoanTermsError` gets no new kind.
  - Extras on distinct rows only, and holidays that don't overlap, both in increasing order.
  - The invariant "an extra never adds rows" holds only for a fixed payment. Under `keep-term`, a
    recomputed minimal payment can use more of the remaining rows (SPEC counter-example).
- The example values were worked out by hand with exact rationals. The role guard blocks scratch files and
  heredoc scripts, so no script checked them. The tests phase should check H2–H15 independently and stop
  if a stated value is wrong.
- No public fact is needed: the open questions are about lender practice, and each is covered by a
  per-call option or a stated default. No `data/facts.json` entry and no ADR.

Tests phase (2026-12-17), test-writer's choices, not asked:
- H2–H15 checked against an independent reference of the Plan rules; all stated values match [V by
  computation, the SPEC is the source].
- Tests beyond the stated examples, derived from the Plan rules [U]: H14 under keep-end with maxRows 3
  (600, 600); X8 + holiday {2, 2, principal} with maxRows 5 (5 rows); the cap on a fixed payment (X8,
  extras [{2, 5 000}]); the rows of the accepted H16 plans; the H16 plan cases also run against
  `plannedScheduleFromPayment`; termMonths above maxRows is reported before an invalid plan.
- `DEFAULT_SCHEDULE_PLAN` is stubbed as `{}` so the B15 tests fail until the implement phase [U].
- Example plans are built from the SPEC's literal empty plan (`EMPTY_BP_PLAN`), not from
  `DEFAULT_SCHEDULE_PLAN`, so a wrong default fails only B1/B15 [U].
