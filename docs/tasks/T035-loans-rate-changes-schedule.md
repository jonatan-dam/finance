---
id: T035
title: "Loans: rate changes within a schedule"
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#rate-changes-within-a-schedule
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal

Let a loan schedule use more than one yearly rate: when the loan's rate comes from a dated fact series
(`rate.fact_prefix`), later periods of that series apply to the rows they cover, instead of the one rate
picked on the balance date (T034). A config rate (`rate.value`) stays one rate for the whole schedule.
On an annuity loan the term is kept and the payment is recomputed from the remaining balance and the
remaining rows at each rate change; a serial loan keeps its instalment and only the interest changes.
The spec phase writes the new section in `src/loans/SPEC.md` and moves "rate changes within a schedule"
out of the Amortisation and T034 out-of-scope lists.

## Acceptance criteria (copied from the approved SPEC section)
Copied from `src/loans/SPEC.md` § Acceptance criteria, Rate changes within a schedule (T035); the SPEC
wins if the two differ. Examples W1–W10 and V1–V12 are in the SPEC's Synthetic examples.

- [ ] K1 No changes: both rate-change functions with `changes` empty give exactly the result of
      `amortisationSchedule` or `scheduleFromPayment` for the same arguments (W1 and the property test),
      for both kinds of loan and every result, failures included.
- [ ] K2 Rate of a row: each row's interest is `monthlyInterest(opening balance, rate of that row,
      interestRounding)`, where the rate is that of the last change with `fromRow` ≤ the row (W5, W6).
- [ ] K3 Annuity with a term: at a change to a different value, the payment from that row on is the
      smallest whole-øre payment that clears the opening balance within the remaining rows at the new
      rate (W2, W3). The rows from a change row up to the row before the next change equal the first rows
      of `amortisationSchedule` for (opening balance, new rate, remaining rows). The schedule has at most
      `termMonths` rows and never gives `payment-too-low`.
- [ ] K4 Only on change: an annuity change to the value already in force changes nothing (W4: X3's
      rows; a recomputed payment would be 333).
- [ ] K5 Serial: the principal parts are `allocate(principal, termMonths)` in order, and the row count
      equals `amortisationSchedule`'s, whatever the changes (W5).
- [ ] K6 Fixed payment: every row but the last pays `payment` (W6). A row whose interest reaches the
      payment gives `payment-too-low` (W7). A change beyond the last row has no effect (W8; W1 with
      `fromRow` 4).
- [ ] K7 Validation: every case of W9 gives `invalid-terms` with the stated field. The Amortisation
      table is checked before any change; changes are checked in list order, `fromRow` before
      `annualRate`; a zero balance with an invalid change still fails.
- [ ] K8 Thrown errors: a change `annualRate` of `{}` cast to `Rate`, and `changes` of `null` cast, throw
      `TypeError` from both functions (W10). An annuity whose recomputed payment would exceed
      `Number.MAX_SAFE_INTEGER` throws `RangeError`.
- [ ] K9 Row rates from the series: V1, V2, V3 and V4 give the stated rates per row and the stated
      interest. A new period applies from the first row whose interest period starts on or after its
      `applies_from` (V4); a row whose payment day is the period's first day keeps the old rate (V3).
- [ ] K10 `rateSteps`: V1–V12 give exactly the stated steps. The first step is `{ fromRow: 1, rate,
      carried: null }` with `rate` equal to the result's `rate`. A config rate has one step (V11). An
      empty schedule has one step (V12).
- [ ] K11 Carried rates: V5 (no period after the series ends), V6 (`"unknown"` value) and V9 (negative
      value) keep the previous row's rate for the carried rows, with the stated `carried`, and their
      interest uses that rate.
- [ ] K12 Annuity with a term from config: V7 (same value in a new period: rows equal the single-rate
      schedule, no new payment) and V8 (new payment 102 434 from row 8; rows 8–12 equal
      `amortisationSchedule` for the balance after row 7 at 5 % over 5 rows).
- [ ] K13 Fixed payment from config: V10 gives the stated rows, with payment 250 000 kept after the
      change at row 3.
- [ ] K14 Composition: for V1–V12, `rate` and `input` deep-equal what T034 gives for the same call
      (`resolveLoanRate` and `scheduleInputFromConfig` with row 1's rate), and `rows` deep-equals the
      rate-change function that `input.kind` names, called with the changes of step 4. Failures are as in
      T034 (Z4–Z11, Z13, Z14 unchanged); no result has an `invalid-terms` field starting with `changes`.
- [ ] K15 Bounded work: V10 with `max_schedule_rows` 1 000 000 000 gives the same result and finishes
      within the default test timeout. With prefix `example.missing` it still gives `unknown-series`
      without throwing.
- [ ] K16 Approved tests: the tests phase changes only these approved loans tests, and only as stated.
      In `schedule-from-config.compose.test.ts`: the N6 rows check (amended N6), the Z12 whole-result
      check (adds `rateSteps`, V11) and the N8 test (replaced by V1). In
      `schedule-from-config.properties.test.ts` and its helper `composeReference`: the N11 composition
      property follows the T035 composition. In the exports tests: the runtime export list (K17). If any
      other approved test fails, the tests phase stops and reports it.
- [ ] K17 `src/loans/index.ts` exports `amortisationScheduleWithRateChanges`,
      `scheduleFromPaymentWithRateChanges` and the types `RateChange`, `CarriedRate` and `RateStep`
      besides the names of A16, M13 and N10, and nothing else. Imports stay as in N10 (`src/facts` at
      runtime: lookup functions only, no file read). The rest of A16 (no `Date`, no `Math.random`, no
      floating point on money, no rate literal) holds for the new code.
- [ ] K18 Property tests (fast-check) check every T035 invariant in the SPEC's Invariants section. Amortisation: the terms of A15
      with 0–5 changes, `fromRow` 2 to `termMonths` + 2, rates 0–30 % in steps of 0.01 %, some changes to
      the value in force. Config: the series, loans and dates of N11, with series that have gaps, an
      `"unknown"` period and a closed last period.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done; ready for the tests gate (`pnpm task approve T035 tests`).
- **Stubs and fixtures:** `src/loans/index.ts` (the two rate-change functions throw "not implemented"),
  `src/loans/types.ts` (`RateChange`, `CarriedRate`, `RateStep`, `LoanSchedule.rateSteps`);
  `fixtures/loans/facts-fy-added.json` (index FY = FX plus these); helpers `tests/helpers/rate-changes.ts`
  (test oracles: schedule reference with exact bigint interest, per-row `factOn` row-rate reference,
  step 4 changes, `rateSteps`; checked against W2–W6 and V1–V12) and `tests/helpers/index-fy.ts`.
- **Test files** (`pnpm test -- src/loans`: 125 failing, every one on "not implemented", a missing
  `rateSteps` or a T034 single-rate value; nothing fails on syntax, imports or fixtures):
  - `src/loans/amortisation.rate-changes.test.ts`: K1–K8 (W1–W10). Fails: the stubs throw "not
    implemented" (W10 and the RangeError case: wrong error class, the stub's Error).
  - `src/loans/amortisation.rate-changes.properties.test.ts`: K18 Amortisation part (every invariant of
    the first T035 list). Fails: "not implemented".
  - `src/loans/schedule-from-config.rate-changes.test.ts`: K9–K15 (V1–V12). Fails: the T034 code has no
    `rateSteps` and uses one rate for all rows; the K14 rows checks call the stubs. The K14 failure checks
    (Z4–Z11, Z13, Z14 as in T034) and the `unknown-series` part of K15 pass by design.
  - `src/loans/schedule-from-config.rate-changes.properties.test.ts`: K18 config part (every invariant of
    the second T035 list; series with gaps, "unknown" and negative periods, closed or open last period,
    mostly short periods). Fails: missing `rateSteps`, or the reference calls the stubs. "Nothing thrown"
    and "pure and deterministic" pass by design (the T034 code already holds them).
  - K16 amendments: `schedule-from-config.compose.test.ts` (N6 rows from the rate-change function with
    the step 4 changes, Z12 whole result adds `rateSteps` (V11), N8 replaced by V1; fails on the stubs or
    the single-rate rows); `tests/helpers/schedule-from-config.ts` `composeReference` follows the T035
    composition, so the N11 composition property in `schedule-from-config.properties.test.ts` fails on
    the stubs; the runtime export lists in `amortisation.exports.test.ts` and
    `schedule-from-config.exports.test.ts` (K17, pass: the stubs are exported). No other approved test
    fails.
- **Done:** this session amended `schedule-from-config.compose.test.ts` (K16), wrote
  `schedule-from-config.rate-changes.properties.test.ts` (K18 config part) and ran all loans tests;
  commit "T035: hand-off tests".
- **Failing checks:** none outside the intended ones. `pnpm typecheck` PASS, `pnpm fixtures:check`
  PASS, eslint on the new files PASS; `pnpm test -- src/loans` has the 125 intended failures above.
- **Next step:** owner reviews and approves the tests gate; then the implement phase.
- **Files changed:** `src/loans/index.ts`, `src/loans/types.ts`, `src/loans/amortisation.exports.test.ts`,
  `src/loans/schedule-from-config.exports.test.ts`, `src/loans/schedule-from-config.compose.test.ts`,
  `src/loans/amortisation.rate-changes.test.ts`, `src/loans/amortisation.rate-changes.properties.test.ts`,
  `src/loans/schedule-from-config.rate-changes.test.ts`,
  `src/loans/schedule-from-config.rate-changes.properties.test.ts`, `tests/helpers/schedule-from-config.ts`,
  `tests/helpers/rate-changes.ts`, `tests/helpers/index-fy.ts`, `fixtures/loans/facts-fy-added.json`,
  `docs/STATUS.md`.
- Decision: `LoanSchedule.rateSteps` is optional in `types.ts` for now, because a required field would
  break the type check of the T034 code, which this role may not edit. The implement phase makes it
  required, as the SPEC says, and moves the stubs into `amortisation.ts` [U: decision].
- SPEC-QUESTION: K16 does not list the N10 `LoanSchedule` type-equality test in
  `schedule-from-config.exports.test.ts`, but the new `rateSteps` field means it has to change. The
  change is as small as possible: the rest of the type must still match exactly, and `rateSteps` must
  be `readonly RateStep[]`.

## Decisions and assumptions (with labels)
- Later rates come only from the periods of the loan's dated fact series; no new config option for
  planned rate changes [U: decision, task interview 2026-12-17].
- Annuity loans keep the term after a rate change and get a new payment [U: decision, task interview
  2026-12-17].
- How a rate period that starts in the middle of a payment period maps to rows (rows have no dates yet)
  is decided in the spec phase and recorded with a label [U: decision, task interview 2026-12-17].
- Risk is `money`: the schedule's interest and payments change with the rate [U].
- Out of scope (unless the spec phase says otherwise): row dates and day-count interest, extra payments
  and payment holidays, reference rate plus margin, splitting one payment period across two rates [U].

Spec phase (interview 2026-12-17):
- Row 1 keeps T034's rate on the balance date. Row k ≥ 2 uses the fact that covers the day after row
  k − 1's payment day (the start of its interest period), so a new rate applies from the first payment
  period that starts on or after `applies_from`. Fixed rule, not a config option [U: decision, spec
  interview 2026-12-17]. Whether lenders do the same is an open question [?].
- Row payment days come from the T033 payment-day rules (k-th planned payment day after the balance
  date). They are used for the rate lookup only; rows still carry no dates [U: decision].
- An annuity loan with a fixed `monthly_payment_ore` keeps that payment at a rate change; the split and
  the row count change, and `payment-too-low` if interest reaches the payment [U: decision, spec
  interview 2026-12-17].
- A later row with no usable rate (no period, `"unknown"` value, wrong unit or negative value) keeps the
  previous row's rate, and `rateSteps` records why (`carried`) [U: decision, spec interview 2026-12-17].
  A negative later fact is carried rather than an error so that the result never depends on how far an
  implementation looks ahead [U: decision, spec phase].
- `loanScheduleFromConfig` changes behaviour for fact-rate loans and its result gains `rateSteps`; the
  approved tests listed in K16 are amended in the tests phase [U: decision, spec interview 2026-12-17].
- Two exported building blocks in Amortisation, `amortisationScheduleWithRateChanges` and
  `scheduleFromPaymentWithRateChanges`, take changes by row number with no dates or facts [U: decision,
  spec interview 2026-12-17].
- An annuity payment is recomputed only when the rate value differs (core `rateEquals`), so equal
  adjacent periods leave the payment untouched [U: decision, spec interview 2026-12-17].
- No new public fact is needed: the spec uses no rate or limit value. No ADR: the decisions are local to
  the loans module [U].
- Plan-phase hint: change rows may be derived from the series' period boundaries (facts `allFacts`)
  instead of one lookup per row; the result must equal the per-row rule (SPEC § Row rate rules,
  Lookups) [U].
