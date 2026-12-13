---
id: T017
title: Loan amortisation (tests and implementation)
module: loans
type: feature
risk: money
spec: src/loans/SPEC.md#amortisation
allow_deps: false
paths: []
created: 2026-12-12
---
## Goal
Implement the Amortisation section of `src/loans/SPEC.md` (approved in T012): payment schedules for
annuity and serial loans in integer øre, with `amortisationSchedule(terms, conventions?)`,
`scheduleFromPayment(...)`, `monthlyInterest`, validation and `DEFAULT_LOAN_CONVENTIONS`. Tests
first, covering criteria A1–A18 (A17–A18 added at this task's spec gate), the invariants and examples
X1–X18, then the implementation, using
only `src/core/index.ts` (including T013's rate helpers).

## Acceptance criteria (copied from the approved SPEC section)

From `src/loans/SPEC.md` § Acceptance criteria › Amortisation (T012). A1–A16 approved in T012;
A17–A18 amended in T017, draft, awaiting the spec gate.

- [ ] A1 `monthlyInterest` equals the exact `balance × annualRate ÷ 12` rounded once with the given mode, for all five modes (example X5, including a tie and a non-terminating value).
- [ ] A2 `amortisationSchedule` serial: principal parts equal core `allocate(principal, termMonths)` in order; interest per row follows A1 on the opening balance; examples X1 and X2.
- [ ] A3 `amortisationSchedule` annuity: every row but the last pays the same `payment`; the last pays the remaining balance plus its interest and is ≤ that payment; examples X3 and X4.
- [ ] A4 Annuity minimality: for the annuity payment `P` of a schedule, `scheduleFromPayment` with `P − 1` (when `P > 1`) does not reach 0 within `termMonths` rows (`payment-too-low` with `maxRows = termMonths`), and with `P` it gives the same rows as `amortisationSchedule`.
- [ ] A5 The interest rounding convention changes the result as in X4 (`ceil` gives a payment 1 øre higher than the other modes).
- [ ] A6 `scheduleFromPayment` with a payment above row 1's interest gives rows with principal `min(payment − interest, balance)`; example X6 (rate 12 %) and X8 (rate 0).
- [ ] A7 `scheduleFromPayment` with a payment ≤ row 1's interest gives `payment-too-low` (X7, payment equal to the interest), and returns without iterating up to `maxRows` (a test with `maxRows` 10⁹ finishes).
- [ ] A8 A schedule that would need more than `maxRows` rows gives `payment-too-low` (X7 with `maxRows` 2; X8 with `maxRows` 3); with exactly `maxRows` rows it succeeds (X8 with `maxRows` 4).
- [ ] A9 `feePerPayment` appears as `fee` on every row, including the last, and never changes `payment`, `principal` or `balanceAfter` (X1).
- [ ] A10 A zero principal or balance with valid other input gives `ok` with an empty list, for both functions and both kinds.
- [ ] A11 Validation returns `invalid-terms` with the field named in the Rules table, in that order: one test per row of the table, plus a test with two invalid fields that expects the earlier one, and a zero principal with an invalid `termMonths` that expects `termMonths`.
- [ ] A12 `termMonths` greater than `maxRows` gives `invalid-terms` field `termMonths`; equal to `maxRows` is accepted.
- [ ] A13 Omitting `conventions` gives the same result as passing `DEFAULT_LOAN_CONVENTIONS`, which is `{ interestRounding: "half-away-from-zero", maxRows: 1200 }`.
- [ ] A14 The planner's expectations hold: serial 12 000 000 øre at 8 % over 120 months has row 1 interest 80 000 and payment 180 000; serial 12 000 000 øre at 6 % over 120 months has row 1 interest 60 000 and first-12-row interest 687 000 (planner E14, E18).
- [ ] A15 Property tests (fast-check, an existing dev dependency) check every invariant below over generated terms: principal 0–10¹⁰ øre, rate 0–30 % in steps of 0.01 %, `termMonths` 1–600, every rounding mode, fee 0–10⁵ øre.
- [ ] A16 `src/loans/index.ts` exports the Amortisation names above (and, until the other sections are specified, nothing else); the module imports only `src/core/index.ts` for this section; no `Date`, no `Math.random`, no floating point on money, no rate literal.
- [ ] A17 Early row bound: `scheduleFromPayment` with `ceil(balance ÷ payment) > maxRows` gives `payment-too-low` and returns without iterating (X16: a test with `maxRows` 10⁹ finishes); with `ceil(balance ÷ payment) = maxRows` it does not short-circuit (X8 with `maxRows` 4 succeeds, with `maxRows` 3 gives `payment-too-low`).
- [ ] A18 Thrown errors: an `annualRate` not built by core makes both functions throw `TypeError`, not return `invalid-terms` (X18); an annuity whose payment would exceed `Number.MAX_SAFE_INTEGER` throws `RangeError` (X17); the error union has exactly the two kinds `invalid-terms` and `payment-too-low`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan: done, awaiting the plan gate. (spec and tests: done and approved in
  earlier sessions.)
- **Done:** `docs/tasks/T017-plan.md`: 7 steps, one new file `src/loans/amortisation.ts`, `index.ts`
  becomes re-exports only. Design D1–D7: validation in Rules-table order; one shared fixed-payment row
  loop with both early exits (`P ≤` row 1 interest; `ceil(b ÷ P) > maxRows` checked in bigint); serial
  via core `allocate`; annuity by integer binary search with `hi` capped at the safe range and
  `RangeError` when the cap does not clear (X17). Earlier: interface stubs, oracle
  `tests/helpers/loans.ts`, 181 tests in 7 `src/loans/amortisation.*.test.ts` files (tests phase).
  Commit: "T017: hand-off plan".
- **Next step:** owner runs `pnpm task approve T017 plan` (or rejects with a reason); then the
  implementer follows the plan's steps 1–7.
- **Failing checks:** the 172 non-static loans tests fail against the stubs, as intended until the
  implement phase; no code changed in this session.
- **Files changed:** docs/tasks/T017-plan.md, docs/tasks/T017-loan-amortisation.md, docs/STATUS.md.
- SPEC-QUESTION: none. Open questions for the plan gate: none. Watch item: A4 property-test run time
  against vitest's 5 s default [L: estimate, not measured].

## Decisions and assumptions (with labels)
- Module, type, risk and spec anchor inferred from T012 and `src/loans/SPEC.md` § Amortisation [L].
- No new dependency: property tests use fast-check, an existing dev dependency (SPEC A15) [L].
- Depends on T013 (core `multiplyDivide`, rate helpers), merged [V: docs/STATUS.md].
- Out of scope, separate follow-ups: rate changes within a schedule, extra payments and payment
  holidays, row dates and day-count interest, `loans[]` config mapping [V: T012 decisions].
- Spec gate (T017), SPEC checked against merged core: `multiplyDivide`, `rateSign`, `allocate`,
  `isMoney`, `parsePercent` exist with the meanings the SPEC uses [V: `src/core/index.ts`,
  `src/core/rate.ts`]. Four gaps settled with the owner as requirements [decision]:
  - A non-core `annualRate` throws core's `TypeError`; loans does not catch it (A18, X18).
  - Early row bound `ceil(balance ÷ payment) > maxRows` gives `payment-too-low` without iterating;
    same result as the loop, bounds the work for a large `maxRows` (A17, X16).
  - Amounts past the safe-integer range throw `RangeError`; no new `LoanTermsError` kind, so the
    planner's error union is unchanged (A18, X17).
  - Schedules are `readonly` in the types only, not frozen at runtime (Out of scope).
- The early row bound is sound because interest is never negative (rate ≥ 0 is validated first), so
  each row's principal is at most the payment [L: derived from the Rules; checked by hand on X8, X16].
- No new public facts; no planner SPEC change (names, signatures and error kinds unchanged).
- Tests phase, readings of the SPEC that the tests fix:
  - A foreign `annualRate` with principal or balance 0 still throws `TypeError`: validation (row 2)
    runs before the zero-balance rule [L: Rules › Validation].
  - `-0`, `1.5` and `NaN` as principal, balance, payment or fee are `invalid-terms`: core `isMoney`
    rejects them [L: Rules table row 1 "a Money (core isMoney)"].
  - `monthlyInterest(MAX_SAFE_INTEGER, 1 300 %)` throws `RangeError` [L: "core throws RangeError
    outside the safe range"].
  - A16 "no floating point on money, no rate literal" is checked statically: no `parseFloat`,
    `toFixed`, `toPrecision`, `Math.round`, no decimal number literal, and no `parsePercent` or
    `parseRate` in loans source [decision].
  - "Returns without iterating" (A7, A17) is a 2 s timeout with `maxRows` 10⁹ [decision].
  - The `DEFAULT_LOAN_CONVENTIONS` stub throws from its getters so the A13 tests fail before the
    implementation; the implementer replaces it with a plain object [decision].
- Plan phase: `1200` (default `maxRows`) and `12` (months per year) are named constants for SPEC
  conventions, not rates or limits from data/ [L]. The SPEC status lines ("draft", "not yet
  implemented") are left for a status-sync chore after merge, as in T016 [decision].
