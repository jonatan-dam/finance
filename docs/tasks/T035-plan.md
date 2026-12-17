# Plan: T035 Loans: rate changes within a schedule

Spec: `src/loans/SPEC.md` § Rate changes within a schedule (Rate-change rules, Row rate rules,
Composition rules T035), acceptance criteria K1–K18, examples W1–W10 and V1–V12. Type `feature`, risk
`money`, `allow_deps: false`. The approved tests are frozen; the oracles in `tests/helpers/rate-changes.ts`
show the expected rules but must not be imported by `src/`.

## Steps (at most 7)

1. **Change validation and fixed payment with changes**: `src/loans/amortisation.ts`.
   - `validateChanges(changes)`: `Array.isArray` false throws `TypeError` (fixed message, no values). Then
     in list order, for each i: `fromRow` a safe integer ≥ 2 and > the previous `fromRow`
     (`changes[i].fromRow`), then `isNonNegativeRate(annualRate)` (`changes[i].annualRate`; `rateSign`
     throws core's `TypeError` for `{}`, which propagates). Runs after the existing table
     (`validatePaymentArgs` / `validateScheduleArgs`) and before the zero-balance rule.
   - A small rate cursor: walks the (already validated, increasing) changes as the row index rises and
     gives the rate of row i (last change with `fromRow ≤ i`, else the base rate). No look-ahead.
   - `scheduleFromPaymentWithRateChanges`: the early checks of T012/T017 (`failsWithoutIterating` with
     row 1's interest at the base rate), then the row loop of `fixedPaymentRows` with interest from the
     cursor; any row with `P ≤ I` gives `payment-too-low`; more than `maxRows` rows gives
     `payment-too-low`. The existing T012 functions stay unchanged.
   Done when the fixed-payment cases of `src/loans/amortisation.rate-changes.test.ts` (W1, W6–W10 for
   `scheduleFromPaymentWithRateChanges`) pass and all T012/T017 tests still pass.

2. **Term schedules with changes**: `src/loans/amortisation.ts`.
   - `amortisationScheduleWithRateChanges`: validation as in step 1; zero principal gives `ok []`.
   - Serial: the parts of `allocate(principal, termMonths)` in order, interest from the cursor (same
     stop rule as `serialRows`).
   - Annuity, term `n`: row 1's payment is `annuityPayment(principal, rate 1, rounding, n)`. At row
     i ≥ 2 with opening balance `b > 0`: if `!rateEquals(rate i, rate i−1)`, `P = annuityPayment(b,
     rate i, rounding, n − i + 1)` (its `RangeError` propagates, K8); else `P` is kept. Row principal
     `min(P − I, b)`. Ends within `n` rows by construction; no `payment-too-low` path.
   Done when all of `src/loans/amortisation.rate-changes.test.ts` and
   `src/loans/amortisation.rate-changes.properties.test.ts` pass.

3. **Public exports**: `src/loans/index.ts`. Delete the T035 stubs and the eslint comments; re-export
   `amortisationScheduleWithRateChanges` and `scheduleFromPaymentWithRateChanges` from
   `./amortisation.js` in the existing Amortisation export block. The type exports are already there.
   Done when `src/loans/amortisation.exports.test.ts`, `src/loans/schedule-from-config.exports.test.ts`
   and `src/loans/schedule-input.exports.test.ts` pass.

4. **Row payment days**: `src/loans/schedule-input.ts` (internal exports only, not via `index.ts`).
   Add integer-only helpers next to `payDay`/`monthIndex` (no `Date`, A16):
   - the month index of row 1: for a `payment` input, the first payment day strictly after `asOf`;
     for a `term` input, the later of that and the first payment on or after `start_date` (same rule
     as `rowPaymentDay` in the test helper);
   - row k's payment day = the payment day of month (row 1's month + k − 1), as a `Day`;
   - `nextDay(Day)` and `formatDay(Day): IsoDate` (zero-padded `YYYY-MM-DD`), and a `Day` comparison.
   Done when `pnpm typecheck` passes and the T033 tests still pass (no behaviour change).

5. **Row rates from the series**: new `src/loans/row-rates.ts` (internal).
   - `rowRatesFromSeries(loan, input, asOf, facts, row1Rate, cap)` returns the candidate rows with their
     `RowRate` (`{ rate, carried }`), where `cap` is `terms.termMonths` for `term` and `maxRows` for
     `payment`. Config rate: no candidate rows.
   - Candidate rows: row 2, plus, for each fact of the series (same filter as facts `factOn`: id
     `<prefix>.<one segment>`, `applies_from` non-null, taken from `allFacts`), the boundary dates
     `applies_from` and the day after `applies_to` (when not null), plus the first day after
     9999-12-31. Each boundary date `d` maps to the smallest row k ≥ 2 whose rate date (the day after
     row k − 1's payment day) is ≥ `d`; rows > `cap` are dropped; sort and de-duplicate. Between two
     candidate rows every lookup is the same, so this equals the per-row rule (SPEC § Lookups).
   - At each candidate row, in increasing order, apply the lookup table of § Row rate rules: rate date
     after 9999-12-31 → `no-period` without calling `factOn`; else `factOn` (catch nothing: the series
     is known to exist after step 2 of the composition), then `asRate` (unknown → `unknown-value`), unit
     `percent_per_year`, `rateSign ≥ 0`; a failure carries the previous candidate's whole
     `ResolvedRate` with the `carried` reason.
   - `changesOf(candidates)`: a change wherever `annualRate` is not `rateEquals` to the previous
     candidate's (row 1 first). `stepsOf(candidates, rowCount)`: step 1 `{ fromRow: 1, rate: row1Rate,
     carried: null }`, then a step at each candidate row ≤ `rowCount` whose rate (source, factId, label,
     `rateEquals` value) or `carried` (reason, factId) differs from the step in force. Plain field
     comparison (no `node:util`, the import test allows only module files, core, facts, config).
   Done when `pnpm typecheck` passes; behaviour is checked in step 6.

6. **Composition T035**: `src/loans/schedule-from-config.ts`, `src/loans/types.ts`.
   - Steps 1–3 unchanged. Step 4: `rowRatesFromSeries` and `changesOf`. Step 5: the rate-change
     function by `input.kind`, with `changes`. Step 6: `rateSteps = stepsOf(candidates, rows.length)`.
     Result `{ rate, input, rateSteps, rows }`.
   - `types.ts`: make `LoanSchedule.rateSteps` required (`readonly rateSteps: readonly RateStep[]`) and
     drop the temporary comment; update the file header comments of the touched files.
   Done when `src/loans/schedule-from-config.rate-changes.test.ts`,
   `src/loans/schedule-from-config.rate-changes.properties.test.ts`,
   `src/loans/schedule-from-config.compose.test.ts`, `src/loans/schedule-from-config.properties.test.ts`
   and `src/loans/schedule-from-config.rate.test.ts` pass.

7. **Whole check**: no new files outside `src/loans/`. `pnpm test -- src/loans` all green, then
   `pnpm check`. Confirm that `git diff <approved tests commit> -- '*.test.ts' tests/ fixtures/` is
   empty (the commit "T035: hand-off tests" or the approved-tests commit after it; no test edited in the
   implement phase). Done when `pnpm check` passes.

## Files to touch
- `src/loans/amortisation.ts`: `validateChanges`, rate cursor, `amortisationScheduleWithRateChanges`,
  `scheduleFromPaymentWithRateChanges` (T012 functions unchanged).
- `src/loans/index.ts`: stubs replaced by re-exports.
- `src/loans/schedule-input.ts`: internal row payment-day and day helpers (no behaviour change).
- `src/loans/row-rates.ts` (new): row rates at boundary rows, `changesOf`, `stepsOf`.
- `src/loans/schedule-from-config.ts`: composition steps 4–6 and `rateSteps`.
- `src/loans/types.ts`: `rateSteps` required.
- `docs/tasks/T035-loans-rate-changes-schedule.md` (Progress), `docs/STATUS.md` at hand-off.

## Acceptance criteria
- [ ] K1 No changes equals T012: steps 1, 2; `amortisation.rate-changes.test.ts` (W1),
      `amortisation.rate-changes.properties.test.ts`.
- [ ] K2 Rate of a row: steps 1, 2 (cursor); `amortisation.rate-changes.test.ts` (W5, W6), properties.
- [ ] K3 Annuity recomputed payment at a change: step 2; `amortisation.rate-changes.test.ts` (W2, W3),
      properties.
- [ ] K4 Only on change (`rateEquals`): step 2; `amortisation.rate-changes.test.ts` (W4).
- [ ] K5 Serial parts and row count: step 2; `amortisation.rate-changes.test.ts` (W5), properties.
- [ ] K6 Fixed payment, `payment-too-low`, change beyond last row: step 1;
      `amortisation.rate-changes.test.ts` (W6–W8).
- [ ] K7 Validation order and fields: step 1 (`validateChanges`), used in step 2;
      `amortisation.rate-changes.test.ts` (W9).
- [ ] K8 `TypeError` and `RangeError`: steps 1, 2; `amortisation.rate-changes.test.ts` (W10, RangeError).
- [ ] K9 Row rates from the series (V1–V4): steps 4, 5, 6; `schedule-from-config.rate-changes.test.ts`.
- [ ] K10 `rateSteps` (V1–V12): steps 5, 6; `schedule-from-config.rate-changes.test.ts`.
- [ ] K11 Carried rates (V5, V6, V9): step 5; `schedule-from-config.rate-changes.test.ts`.
- [ ] K12 Annuity with a term from config (V7, V8): steps 2, 6; `schedule-from-config.rate-changes.test.ts`.
- [ ] K13 Fixed payment from config (V10): steps 1, 6; `schedule-from-config.rate-changes.test.ts`.
- [ ] K14 Composition and unchanged failures: step 6; `schedule-from-config.rate-changes.test.ts`,
      `schedule-from-config.compose.test.ts`, `schedule-from-config.properties.test.ts`.
- [ ] K15 Bounded work (maxRows 1 000 000 000; `example.missing`): step 5 (candidate rows bounded by the
      series size, not by `cap`), step 1 (loop ends at balance 0); `schedule-from-config.rate-changes.test.ts`.
- [ ] K16 Approved tests unchanged in this phase: step 7; `git diff` check and `pnpm test -- src/loans`.
- [ ] K17 Exports and import/clock/float rules: step 3 (and steps 4–5 import only `./*.js`, core,
      facts lookup functions); `amortisation.exports.test.ts`, `schedule-from-config.exports.test.ts`.
- [ ] K18 Property tests: steps 1, 2, 5, 6; `amortisation.rate-changes.properties.test.ts`,
      `schedule-from-config.rate-changes.properties.test.ts`.

## Risks
- **Boundary mapping differs from the per-row rule** (off by one at a payment day that is a period's
  first day, V3; month-end payment days; leap years): compare against the per-row oracle the property
  tests use; keep the mapping as "smallest k ≥ 2 with rate date ≥ d" and always include row 2 [L].
  Fallback if it gets hairy: per-row lookups up to `min(cap, rows that can exist)` are not allowed for
  `payment` inputs (K15), so the boundary approach is required there [V: SPEC § Lookups, K15].
- **Dates after 9999-12-31**: `factOn` compares ISO strings, and a five-digit year string sorts before
  `9999-…`, so a lookup could wrongly hit a period. Decide "no-period" for those rate dates before calling
  `factOn`, and compare `Day` values numerically, never as strings [V: `src/facts/lookup.ts` factOn].
- **Overlapping periods**: `factOn` returns the first fact in file order. The candidate-row approach calls
  `factOn` itself at each candidate, and every period start and end + 1 is a candidate, so the result
  still equals the per-row rule [L].
- **Exact equality with T012 (K1)**: the new loops must give the same rows as `fixedPaymentRows`,
  `serialRows` and the annuity path when no change applies. Keep the same order of operations (interest,
  `min(P − I, b)`, stop at balance 0) and the same `annuityPayment` search; T012 functions stay untouched
  [L].
- **Annuity recompute cost**: each change runs a binary search of `clearsWithin` over the remaining rows;
  with up to a few hundred periods and 1 200 rows this stays well under the test timeout [L].
- **`TypeError` order (K8)**: `changes` not an array must throw even though the base table passes first;
  the W10 tests use valid terms, so checking `Array.isArray` at the start of `validateChanges` (after the
  base table) is enough [V: `amortisation.rate-changes.test.ts`].
- **Literals (A16)**: the only new constants are calendar values (9999 as the last ISO year, month/day
  arithmetic); no rate, limit or decimal literal. Name the year constant with a comment [L].
- SPEC status lines for loans still say draft; the SPEC is not this phase's file, so it stays as is [V].
- The tests-phase SPEC-QUESTION (N10 `LoanSchedule` type test, not named in K16) is already resolved in
  the approved tests; step 6 only makes the field required, which that test accepts [V:
  `schedule-from-config.exports.test.ts`].

## Check commands
- `pnpm check:fast` after each step; `pnpm test -- src/loans` after steps 2, 3 and 6; `pnpm check` before
  /end-session.
