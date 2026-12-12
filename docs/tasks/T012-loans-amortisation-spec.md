---
id: T012
title: Loan amortisation (spec)
module: loans
type: spec-only
risk: money
spec: src/loans/SPEC.md#amortisation
allow_deps: false
paths: []
created: 2026-12-11
---
## Goal

Write the Amortisation section of `src/loans/SPEC.md`: payment schedules for annuity and serial
loans in integer øre. The planner (T006, `src/planner/SPEC.md` § Needed from other modules) needs at
least `Amortisation`, `LoanTerms`, `ScheduleRow`, `LoanTermsError`, `amortisationSchedule(terms)` and
`scheduleFromPayment(balance, annualRate, payment, feePerPayment)` with the meanings stated there. If
this spec changes a name or meaning, amend the planner SPEC at this gate. No code.

## Acceptance criteria (copied from the approved SPEC section)

Draft, awaiting the spec gate (`src/loans/SPEC.md` § Acceptance criteria › Amortisation (T012)):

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

## Progress / hand-off (written by /end-session)

- **Phase and state:** spec phase done; awaiting the owner's spec gate.
- **Done:** `src/loans/SPEC.md` § Amortisation (API, rules, validation table, criteria A1–A16,
  invariants, examples X1–X15, config options, out of scope, open questions); planner SPEC amended
  (loans block, E14/E18 note, resolved open question); T013 goal extended with `multiplyDivide` and a
  rate sign check; loans CLAUDE.md invariant. Commit "T012: hand-off spec".
- **Next step:** owner runs `pnpm task approve T012 spec` (or reject with a reason). After approval:
  create the follow-up tasks listed under Decisions (`pnpm task new`); the loans tests task waits on T013.
- **Failing checks:** none (`public:check` PASS).
- **Files changed:** src/loans/SPEC.md, src/loans/CLAUDE.md, src/planner/SPEC.md,
  docs/tasks/T012-loans-amortisation-spec.md, docs/tasks/T013-core-rate-helpers.md, docs/STATUS.md.

## Decisions and assumptions (with labels)

- Interest basis: each row's interest is the opening balance × annual rate ÷ 12, rounded once; no
  day count [decision, owner-approved requirement]. Planner E14 and E18 hold under it (checked by
  hand; no rounding involved). Daily day-count accrual is a follow-up after core dates.
- Interest rounding is a per-loan option `interestRounding` (any core mode), default
  half-away-from-zero [decision]. Which mode a real lender uses is instance config [?].
- Annuity payment = the smallest whole-øre payment that clears the balance within the term under
  that interest rule; the last row is ≤ the payment [decision]. Found by integer search; no exponent,
  no float. May differ by an øre from a lender's closed-form payment [U]; accepted because the manual
  balance is the source of truth.
- Serial principal = core `allocate(principal, termMonths)` (extra øre on the first rows) [decision].
- Row cap `maxRows`, default 1200 (100 years): a longer fixed-payment schedule gives
  `payment-too-low`; `termMonths > maxRows` gives `invalid-terms` [decision]. The planner's error
  union is unchanged. 1200 is a technical bound for the default constant, not a public rate or limit,
  so it is not a fact.
- Conventions are an optional last argument (`LoanConventions`), defaulting to
  `DEFAULT_LOAN_CONVENTIONS`; the planner's calls stay as specified [decision]. Planner SPEC amended
  at this gate: § Needed from other modules, the E14/E18 note and the resolved open question.
- Core gap: single-rounding `m × rate ÷ divisor` and a rate sign check do not exist [V:
  `src/core/SPEC.md`]; added to T013's goal as `multiplyDivide` and the rate comparison. T012's tests
  task depends on T013.
- No new public facts: lender conventions are per-loan instance config, not public facts.
- Follow-up tasks to create (`pnpm task new`): rate changes within a schedule; extra payments and
  payment holidays; row dates and day-count interest (after core dates); mapping `loans[]` config to
  `LoanTerms` plus the two new config options; loans amortisation tests and implementation.
- The example scripts for X1–X15 could not run in this role (writes outside the spec paths are
  blocked); every example was verified by hand, row by row.
- Interest + principal of each row equals the payment exactly, in øre; the last row clears the
  balance (`src/loans/CLAUDE.md`).
- A fixed payment that does not cover the interest gives `payment-too-low`, never an endless schedule.
- Rates come from config or facts, never literals. Synthetic examples only.
- Depends on T001 (Money). Needed before the planner implementation task.
