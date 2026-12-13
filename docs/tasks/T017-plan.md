# Plan: T017 Loan amortisation (tests and implementation)

Spec: `src/loans/SPEC.md` § Public API › Amortisation (Rules, Thrown errors), § Acceptance criteria
A1–A18, § Invariants, § Synthetic examples X1–X18. Tests approved at the tests gate (181 tests in
`src/loans/amortisation.*.test.ts`, oracle `tests/helpers/loans.ts`); they are frozen.

## Design (decisions for the implementer)

- D1 One implementation file `src/loans/amortisation.ts`; `src/loans/index.ts` becomes re-exports only
  (types from `./types.js`, values from `./amortisation.js`). Imports only `../core/index.js` and own
  files (A16 static test). `types.ts` is unchanged [decision].
- D2 Core functions used: `multiplyDivide`, `rateSign`, `allocate`, `isMoney`, `ore`, `ZERO`, `add`,
  `subtract`, `min`, `compare`/`isZero`. `rateSign` and `multiplyDivide` throw core's `TypeError` for a
  foreign Rate; loans does not catch it (A18, X18) [V: `src/core/rate.ts` `rateParts`]. Core `add`,
  `subtract` and `multiplyDivide` throw `RangeError` outside the safe range [V: `src/core/money.ts`
  `checked`, `src/core/exact.ts` `moneyFromBig`].
- D3 Named constants, no bare literals: `MONTHS_PER_YEAR = 12` (SPEC: "the 12 is months per year, not a
  rate"), `DEFAULT_LOAN_CONVENTIONS = Object.freeze({ interestRounding: "half-away-from-zero",
  maxRows: 1200 })` (a SPEC convention default, not a public rate/limit/tax fact) [L]. The five rounding
  modes as a `Record<RoundingMode, true>` checked with `Object.hasOwn` (so `"toString"` is rejected and
  the type checker forces all five). No decimal literal, no `parsePercent`/`parseRate`, no `Math.round`,
  no `/` on money: integer ceilings and products that may pass 2⁵³ are done in `bigint`.
- D4 Validation: two functions, `validateScheduleArgs(terms, conventions)` and
  `validatePaymentArgs(balance, rate, payment, fee, conventions)`, each returning the first failing field
  in the exact table order (rows 1–8 / 1–6), or `null`. Money: `isMoney(x) && x >= 0` (payment `> 0`);
  counts: `Number.isSafeInteger(x) && x >= 1`; rate: `rateSign(r) >= 0` (throws for a foreign Rate,
  after row 1); row 8 `termMonths <= maxRows` only after `maxRows` is valid. Validation runs before the
  zero-balance rule (zero → `ok` with `[]`).
- D5 Internal `fixedPaymentRows(balance, rate, payment, fee, rounding, maxRows)` used by
  `scheduleFromPayment` and by the annuity: (a) `payment <= monthlyInterest(balance)` → `payment-too-low`
  without iterating (A7); (b) early row bound `BigInt(balance) > BigInt(maxRows) * BigInt(payment)` (that
  is `ceil(b ÷ P) > maxRows`) → `payment-too-low` without iterating (A17, X16); (c) row loop
  `p = min(P − I, b)`, rows until `balanceAfter` is 0; still > 0 after `maxRows` rows → `payment-too-low`.
- D6 Annuity: smallest `P` such that a balance-only probe (same rule as D5, no row objects, with the
  same two early exits, cap `termMonths`) reaches 0. Binary search over integers in
  `[lo, hi]`, `lo = max(ceil(B ÷ termMonths), I₁ + 1)`, `hi = B + I₁` (clears in one row) capped at
  `Number.MAX_SAFE_INTEGER` without calling `add` (compare `I₁` with `MAX_SAFE − B` first). If the capped
  `hi` does not clear, throw `RangeError` (X17). Then return `fixedPaymentRows(B, rate, P, fee, rounding,
  termMonths)`, which equals `scheduleFromPayment(..., P, ...)` because `termMonths ≤ maxRows` (A4).
  Monotonicity: `b ↦ b + I(b)` is non-decreasing (rounding is monotone), so the balance after k rows does
  not increase as `P` grows; the search is sound [L: derived from the Rules, as SPEC says].
- D7 Serial: `allocate(principal, termMonths)`; emit rows while the opening balance is > 0 (stops after
  `min(termMonths, principal)` rows); interest from D5's `monthlyInterest`, `payment = add(I, p)`.

## Steps (at most 7)

1. Constants, `DEFAULT_LOAN_CONVENTIONS`, `monthlyInterest`; index re-exports: `src/loans/amortisation.ts`
   (new), `src/loans/index.ts` (stubs and the eslint-disable removed). `amortisationSchedule` and
   `scheduleFromPayment` move over as "not implemented" for now. Done when
   `pnpm test -- src/loans/amortisation.interest.test.ts` and `amortisation.exports.test.ts` pass and the
   A13 default-value test passes.
2. Validation (D4) and the zero-balance rule for both functions: `src/loans/amortisation.ts`. Done when
   the A10, A11, A13 and A18-TypeError tests in `amortisation.validation.test.ts` pass (the A12
   "1200 accepted" and X17 tests may still fail until steps 4–5).
3. Fixed payment (D5) and `scheduleFromPayment`: `src/loans/amortisation.ts`. Done when
   `pnpm test -- src/loans/amortisation.fixed-payment.test.ts` passes, including the two 2 s timeout tests.
4. Serial (D7): `src/loans/amortisation.ts`. Done when
   `pnpm test -- src/loans/amortisation.serial.test.ts` passes (X1, X2, A9, A14).
5. Annuity (D6) with the `RangeError` for X17: `src/loans/amortisation.ts`. Done when
   `pnpm test -- src/loans/amortisation.annuity.test.ts` and all of `amortisation.validation.test.ts` pass.
6. Properties and full check: no new code expected. Done when `pnpm test -- src/loans` passes all 181
   tests (each property test inside vitest's default 5 s timeout) and `pnpm check` is green. If a
   property test is slow, tighten the probe (D6) only; never touch tests.
7. Hand-off: tick A1–A18 in the task file's Progress notes, record any deviation from D1–D7 with a
   label, then `/end-session T017`.

## Files to touch

- `src/loans/amortisation.ts` (new): constants, `DEFAULT_LOAN_CONVENTIONS`, `monthlyInterest`,
  validation, fixed-payment rows, serial, annuity search.
- `src/loans/index.ts`: re-exports only; the stubs go.
- `docs/tasks/T017-loan-amortisation.md`, `docs/STATUS.md`: Progress at hand-off.
- Not touched: `src/loans/types.ts`, `src/loans/SPEC.md`, every `*.test.ts`, `tests/helpers/loans.ts`.

## Acceptance criteria

- [ ] A1 `monthlyInterest` exact, rounded once, five modes (X5): step 1, `amortisation.interest.test.ts`
- [ ] A2 serial parts = `allocate`, interest per A1 (X1, X2): step 4, `amortisation.serial.test.ts`
- [ ] A3 annuity level payments, last ≤ payment (X3, X4): step 5, `amortisation.annuity.test.ts`
- [ ] A4 annuity minimality and equality with `scheduleFromPayment`: step 5, `amortisation.annuity.test.ts`, `amortisation.properties.test.ts`
- [ ] A5 `ceil` gives 50 752 in X4: step 5, `amortisation.annuity.test.ts`
- [ ] A6 fixed payment `p = min(P − I, b)` (X6, X8): step 3, `amortisation.fixed-payment.test.ts`
- [ ] A7 `P ≤` row 1 interest → `payment-too-low` without iterating: step 3, `amortisation.fixed-payment.test.ts` (2 s timeout)
- [ ] A8 more than `maxRows` rows → `payment-too-low`, exactly `maxRows` ok: step 3, `amortisation.fixed-payment.test.ts`
- [ ] A9 fee on every row, nothing else changes: steps 3–5, `amortisation.serial.test.ts`, `amortisation.fixed-payment.test.ts`, `amortisation.properties.test.ts`
- [ ] A10 zero principal/balance → `ok` `[]`: step 2, `amortisation.validation.test.ts`
- [ ] A11 validation order and fields: step 2, `amortisation.validation.test.ts`
- [ ] A12 `termMonths > maxRows` invalid, equal accepted: steps 2 and 4–5, `amortisation.validation.test.ts`
- [ ] A13 default conventions: step 1–2, `amortisation.validation.test.ts`
- [ ] A14 planner E14, E18: step 4, `amortisation.serial.test.ts`
- [ ] A15 invariants as properties: step 6, `amortisation.properties.test.ts`
- [ ] A16 exports, imports, no clock/random/float/rate literal: step 1 (kept through 6), `amortisation.exports.test.ts`, `pnpm check`
- [ ] A17 early row bound (X16, X8 boundary): step 3, `amortisation.fixed-payment.test.ts` (2 s timeout)
- [ ] A18 `TypeError` for a foreign Rate, `RangeError` for X17, two error kinds: steps 2 and 5, `amortisation.validation.test.ts`

## Risks

- Property-test time: the A4 property (100 runs, `termMonths` up to 600, principal up to 10¹⁰) runs the
  annuity search plus the oracle each time. With D6's bounds the search is about 35 probes of at most
  `termMonths` rows each, balance-only [L: estimate, not measured]. Mitigation: if a test nears the 5 s
  default, add a per-row early exit to the probe (remaining balance > remaining rows × P → fail);
  results do not change. Never raise timeouts in the frozen tests.
- `hi = B + I₁` overflowing for a long loan near `MAX_SAFE_INTEGER` would throw although the real
  payment is safe; D6 caps `hi` and throws only if the cap does not clear [decision].
- A foreign Rate with an invalid principal returns `invalid-terms` `principal` (row 1 runs before
  `rateSign`); with principal 0 it throws `TypeError` (validation before the zero rule) [L: tests-phase
  readings in the task file].
- Serial with a large custom `maxRows` and `termMonths`: `allocate` builds a `termMonths`-long array.
  Accepted: memory and time caps for long valid schedules are out of scope [V: SPEC § Out of scope].
- `1200` and `12` as named constants are SPEC conventions, not rates or limits from data/ [L]; the A16
  static test allows integer literals.
- `src/loans/SPEC.md` status lines still read "draft, awaiting spec gate; not yet implemented". The
  implementer does not edit SPEC; a status-sync chore (as T016) updates them after merge [decision].
- No dependency, no new fact, no planner SPEC change.

## Check commands

- `pnpm test -- src/loans/<file>` for the step's test file; `pnpm check:fast` after each step.
- `pnpm test -- src/loans` and `pnpm check` before `/end-session`.
