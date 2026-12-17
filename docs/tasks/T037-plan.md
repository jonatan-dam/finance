# Plan: T037 Loans: extra payments and payment holidays

Spec: `src/loans/SPEC.md` § Extra payments and payment holidays (Plan rules), § Acceptance criteria
B1–B17, examples H1–H17. Approved tests: `src/loans/amortisation.planned.test.ts`,
`src/loans/amortisation.planned.properties.test.ts`, `src/loans/amortisation.planned.exports.test.ts`,
`src/loans/amortisation.exports.test.ts` (amended for B16), helpers `tests/helpers/planned.ts` and
`tests/helpers/planned-examples.ts`. All are frozen. `allow_deps: false`: no new dependency.

The new code goes in a new internal file `src/loans/planned.ts` (amortisation.ts already has 479
lines). It reuses the T012/T035 helpers in `amortisation.ts`, which become named exports of that file.
They are not re-exported from `index.ts`, so the public runtime list does not change beyond B16.

## Steps (at most 7)

1. **Share the T012/T035 helpers**: `src/loans/amortisation.ts`. Add `export` to `validateScheduleArgs`,
   `validatePaymentArgs`, `validateChanges`, `rateCursor`, `annuityPayment`, `isNonNegativeRate` and
   `PAYMENT_TOO_LOW`/`invalid` (or a small `invalid(field)` copy in planned.ts). Add
   `rowsToClear(balance, rate, payment, rounding, cap): number`. It uses the counting form of
   `clearsWithin`'s loop and returns the row count of the fixed-payment rule, up to `cap`. It returns
   `cap` if the balance is not cleared within `cap` rows or if `payment ≤ interest` on a row. Nothing
   else in the file changes. Done when the 20 approved loans test files from before T037 still pass and
   `index.ts` exports the same runtime names.

2. **Plan validation, default plan, cursors**: new `src/loans/planned.ts`, and `src/loans/index.ts`.
   - `DEFAULT_SCHEDULE_PLAN` = `Object.freeze({ changes: Object.freeze([]), extras: Object.freeze([]),
     holidays: Object.freeze([]), afterExtra: "keep-term", afterHoliday: "extend" })`.
   - `validatePlan(plan): string | null` runs after the Amortisation table, as T035's `validateChanges`
     does. It first throws `TypeError` when `plan` is not a non-null object, or `changes`, `extras` or
     `holidays` is not an array. Then it checks `validateChanges(plan.changes)`, then the extras table
     (`extras[i].row` a safe integer ≥ 1 and > the previous row; `extras[i].amount` `isMoney` and > 0),
     then holidays (`fromRow` a safe integer ≥ 1 and > the previous `toRow`; `toRow` a safe integer ≥
     `fromRow`; `kind` via an own-key `Record<HolidayKind, true>`), then `afterExtra`, then
     `afterHoliday`, each via an own-key Record. The first failure gives the field name of H16. A
     non-core `annualRate` makes `rateSign` throw core's `TypeError` (H17).
   - Cursors that only move forward: `holidayCursor(holidays)` maps row i to `HolidayKind | null`, and
     `extraCursor(extras)` maps row i to an amount or 0. The work grows with the list length, never with
     a holiday's length. `toRow` may be `Number.MAX_SAFE_INTEGER`.
   - Replace the three stubs in `index.ts` with `export { DEFAULT_SCHEDULE_PLAN,
     plannedAmortisationSchedule, plannedScheduleFromPayment } from "./planned.js"`. Remove the stub
     block and its eslint-disable comments. Both functions validate first, then return `[]` for a zero
     balance. Done when B12, B13, B15 and B16 (`amortisation.planned.exports.test.ts`,
     `amortisation.exports.test.ts`) pass.

3. **Fixed payment**: `plannedScheduleFromPayment` in `src/loans/planned.ts`. Follow the Plan rules
   row table. A regular row checks `P ≤ A` and gives `payment-too-low`; holiday rows are not checked.
   Principal is `min(P − A, b)`. A `principal` holiday gives interest `A` and principal 0. A `full`
   holiday gives interest 0 and `capitalised` `A`. Then `rest = b − principal + capitalised`,
   `extra = min(planned, rest)` and `balanceAfter = rest − extra`, all with core `add`/`subtract`/`min`.
   Stop at `balanceAfter` 0. After `maxRows` rows with a balance left, give `payment-too-low`. The early
   bound applies only when `extras` is empty: `BigInt(balance) > BigInt(maxRows) × BigInt(P)` gives
   `payment-too-low` before any row. Do not use `failsWithoutIterating`'s row-1 check here, because row 1
   may be a holiday row. `afterExtra` and `afterHoliday` are validated and then ignored. Done when the F
   cases pass: B1 (fixed payment), B4 (H11), B5 (cap on X8), B7 (H10), B10 (X8 + holiday, `maxRows`
   4 and 5) and B14 (X16 + holiday with `maxRows` 10⁹; X8 + holiday from row 10).

4. **Loan with a term, holidays and rate changes**: `plannedAmortisationSchedule` in
   `src/loans/planned.ts`. Use one row loop for both kinds and keep this state: `left` (starts at `n`),
   `hasPlan`, a recompute `flag`, and the repayment plan (annuity `P` and `planRate`, or serial `parts`
   and `nextPart`). Rule 1: at a regular row where `!hasPlan || flag || (annuity && !rateEquals(rate,
   planRate))`, set `left = max(left, 1)`, then `P = annuityPayment(b, rate, rounding, left)` or
   `parts = allocate(b, left)`, and clear the flag. Rule 2: principal is `min(P − A, b)` or
   `min(parts[nextPart++], b)`. If it is not > 0, throw `RangeError` as an "unreachable" guard, as T035
   does. Rule 3: a `full` holiday row, or any holiday row under `keep-end`, sets the flag. Rule 4: lower
   `left` (floor 0) after a regular row, and after a holiday row only under `keep-end`. Rule 6: if row
   `maxRows` is built and `balanceAfter > 0`, give `invalid-terms` `termMonths`. Done when B1 (term
   loans, X1–X15 and H1 under all four option pairs), B6 (H7, H8), B7 (H9), B8 (H12), B9 (H13) and B10
   (H14) pass.

5. **Extras on a loan with a term (rule 5)**: `src/loans/planned.ts`. After a row with `extra > 0` and
   `balanceAfter > 0`: under `keep-term`, set the flag. Under `keep-payment` with `hasPlan`, set
   `left = min(left, count)`. For an annuity, `count` is `rowsToClear(balanceAfter, planRate, P,
   rounding, left)`. For a serial loan, it is the smallest k ≤ `left` whose next k unused parts sum to at
   least `balanceAfter`, else `left`. Without a plan, change nothing. Rule 5 runs after rule 4, as in the
   reference. Done when B3 (H2, H5 and the keep-term counter-example), B4 (H3, H6), B5 (H4 and the row-4
   extra) and B11 (H15) pass.

6. **Properties and identities**: no new files unless a fix is needed. Run
   `pnpm test -- src/loans/amortisation.planned.properties.test.ts` and the B2 identities in
   `amortisation.planned.test.ts`. Fix any mismatch with the reference in `planned.ts`, never in the
   tests. Done when B2 and B17 pass, and all of `pnpm test -- src/loans` passes.

7. **Whole check and comments**: put file header comments in `planned.ts` that cite the SPEC section,
   as the other files do. Use no decimal literal, no `Math.round`, no `Date` and no `parsePercent`
   (the A16 source checks). Run `pnpm check`. Done when `pnpm check` passes (types, lint, all tests,
   golden, fixtures, secrets, public:check).

## Files to touch
- `src/loans/amortisation.ts`: export the shared helpers and add `rowsToClear`. T012/T035 behaviour
  does not change.
- `src/loans/planned.ts` (new): `DEFAULT_SCHEDULE_PLAN`, plan validation, cursors and the two planned
  functions.
- `src/loans/index.ts`: replace the T037 stubs with a re-export from `./planned.js`.
- `docs/tasks/T037-loans-extra-payments-holidays.md`, `docs/STATUS.md`: Progress and status at
  hand-off.

Approved tests and the helpers in `tests/helpers/` are not edited. `types.ts` already has the seven
T037 types from the tests phase and does not change.

## Acceptance criteria
- [ ] B1 Empty plan or `changes` only equals T012/T035 (rows plus the three fields, failures equal):
      steps 3 and 4. Checked by `amortisation.planned.test.ts` (B1) and the properties test.
- [ ] B2 Row identities on H2–H15: steps 3–6. Checked by `amortisation.planned.test.ts` (B2).
- [ ] B3 Extra, keep-term (H2, H5): step 5. Checked by `amortisation.planned.test.ts` (B3).
- [ ] B4 Extra, keep-payment (H3, H6); fixed payment ignores the option (H11): steps 3 and 5. Checked by
      `amortisation.planned.test.ts` (B4).
- [ ] B5 Extra cap, unreached rows (H4): steps 3 and 5. Checked by `amortisation.planned.test.ts` (B5).
- [ ] B6 Principal holiday (H7, H8): step 4. Checked by `amortisation.planned.test.ts` (B6).
- [ ] B7 Full holiday (H9, H10): steps 3 and 4. Checked by `amortisation.planned.test.ts` (B7).
- [ ] B8 Rates and holidays (H12): step 4. Checked by `amortisation.planned.test.ts` (B8).
- [ ] B9 keep-end over the last term row (H13): step 4. Checked by `amortisation.planned.test.ts` (B9).
- [ ] B10 Row cap (H14; X8 + holiday): steps 3 and 4. Checked by `amortisation.planned.test.ts` (B10).
- [ ] B11 Extra on a holiday row (H15): step 5. Checked by `amortisation.planned.test.ts` (B11).
- [ ] B12 Validation order and fields (H16): step 2. Checked by `amortisation.planned.test.ts` (B12).
- [ ] B13 Thrown `TypeError` (H17): step 2. Checked by `amortisation.planned.test.ts` (B13).
- [ ] B14 Bounded work: steps 2 (cursors) and 3 (early bound). Checked by
      `amortisation.planned.test.ts` (B14).
- [ ] B15 `DEFAULT_SCHEDULE_PLAN` value, frozen, no mutation: step 2. Checked by
      `amortisation.planned.exports.test.ts` and `amortisation.planned.test.ts` (B15).
- [ ] B16 Export list, imports, A16 source rules: steps 1, 2 and 7. Checked by
      `amortisation.exports.test.ts`, `amortisation.planned.exports.test.ts` and `pnpm typecheck`.
- [ ] B17 Property tests: step 6. Checked by `amortisation.planned.properties.test.ts`.

## Risks
- **Throwing position of the shape `TypeError`**: the SPEC states H17 only for otherwise valid input. The
  plan checks the plan's shape where T035 checks `changes`, after the Amortisation table. So invalid
  terms with a `null` plan give `invalid-terms`, not a throw. This is consistent with T035 [L]. The tests
  do not depend on it [V, B13 uses valid terms].
- **Fixed-payment early check on row 1**: T035's `failsWithoutIterating` also fails when `P ≤` row 1's
  interest. Under T037, row 1 may be a holiday row, which is not checked against `P`. Use only the ceil
  bound up front and check `P ≤ A` per regular row. With an empty plan the result is the same as T035,
  because row 1 is then regular (B1) [V by the SPEC rules].
- **Long holidays with a large `maxRows`**: a holiday that runs past `maxRows` still builds rows up to
  `maxRows`. The SPEC allows this ("beyond the last row built"), and no test uses a large `maxRows` with
  an unending holiday on a live balance [V, B14 cases end early or hit the ceil bound]. A shortcut, such
  as failing at once when a `principal` holiday covers through `maxRows` and no extra remains, is
  optional. If added, it must not apply to `full` holidays, where the row-by-row result could be a
  `RangeError` from overflow instead [L].
- **`rowsToClear` when `P ≤ interest`** (keep-payment after a full holiday raised the balance on the same
  row as an extra): the SPEC counts "up to `left` at most", so the function returns `left` there. The
  test reference (`rowsAtPayment`) throws in that case instead. If a B17 run hits it, the mismatch is in
  the frozen reference. The implementer then stops and reports it and does not edit the test [U: whether
  the generators can reach this case].
- **Recompute cost**: each annuity recompute is a binary search over `left` rows. With at most 3 extras
  and 3 holidays (B17) and `maxRows` ≤ 1 200, this is cheap. A full holiday sets the flag on each of its
  rows, but recomputing happens once, at the next regular row [L].
- **Exporting the helpers from `amortisation.ts`**: they are not re-exported by `index.ts`, so B16's
  runtime list is unchanged. Other modules may import only `index.ts`, and the boundary tests enforce
  that [V, `src/loans/CLAUDE.md`].
- No rate, limit or tax literal: the code adds no new constant except the frozen default plan. Money stays
  integer øre via core `add`/`subtract`/`min`, and products for the early bound use bigint [V, project
  rules].

## Check commands
- `pnpm check:fast` after each step; `pnpm test -- src/loans` after steps 2–6.
- `pnpm check` before /end-session.
