# Plan: T212 Loans: the planned payment days in a range

Source: `src/loans/SPEC.md` § Planned payment days, DL1 to DL6 and PL1 to PL9. The new code is one small file,
`src/loans/planned-payment-days.ts`, and a re-export in place of the stub. No dependency, config option, fact or stored data is added.

Approved tests, frozen: every `*.test.ts` in `src/loans` and everything in `tests/helpers`.

State at plan time [V] (local run, 2027-01-02): `pnpm typecheck`, `pnpm lint` and `pnpm format:check` pass. In `src/loans` 66 of 1500 tests
fail, all because of the stub: 44 in `planned-payment-days.test.ts`, 17 in `planned-payment-days.agreement.test.ts` and 5 in
`planned-payment-days.properties.test.ts`.

Every rule is in the module already [V] (read there), so none is written a second time:
- `payment-detection.ts`: `checkedDays` checks and parses a range, and throws `TypeError` with fixed messages.
- `planned-days.ts`: `firstPlannedMonth` (null for a loan without a payment day) and `plannedDay`.
- `schedule-input.ts`: `firstPaymentMonthOnOrAfter`, `lastPaymentMonthOnOrBefore` and `formatDay`.

## Steps (at most 7)
1. The function: new `src/loans/planned-payment-days.ts`. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 2.
   - `export function loanPaymentDays(loan: LoanConfig, days: LoanDays): readonly IsoDate[]`, with the doc comment of the SPEC.
   - First `checkedDays(days)`, before the loan is read (DL5, also for a loan without a payment day).
   - Then `firstPlannedMonth(loan)`; when it is null, give `[]`.
   - Start: the larger of that month and `firstPaymentMonthOnOrAfter(range.from, loan.payment_day)`. End:
     `lastPaymentMonthOnOrBefore(range.to, loan.payment_day)`. For each month from start to end, both included, add
     `formatDay(plannedDay(loan, month))`. When start is after end the result is `[]`, with no extra branch.
   - Holidays, extra payments, `term_months` and balances are not read.
   - A new array on each call; no argument is changed. Imports from config and core are `import type` only.
   - A header comment like those of the other files: the SPEC section, the task, pure, no clock.
2. Export: `src/loans/index.ts`. Done when `pnpm test src/loans` is green (1500 tests at plan time).
   - Replace the stub by `export { loanPaymentDays } from "./planned-payment-days.js";`.
   - Remove the three type imports that only the stub used (`LoanConfig`, `IsoDate`, `LoanDays`). Keep the header comment.
   - Commit steps 1 and 2.
3. All checks: no new files, only fixes in the two files above. Done when every part of `pnpm check` passes, except B11 and B14 of
   `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md` § Known limits).
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts by themselves and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, SPEC or other source file.

## Files to touch
- `src/loans/planned-payment-days.ts`: new, `loanPaymentDays`.
- `src/loans/index.ts`: the re-export instead of the stub and its imports.
- `docs/tasks/T212-loans-planned-payment-days.md` (Progress) and `docs/STATUS.md`: at `/end-session`.

Not touched: `types.ts`, `planned-days.ts`, `payment-detection.ts`, `schedule-input.ts`, `SPEC.md` and `CLAUDE.md` of the module, every
other module, `data/`, `package.json`, and every test and helper.

## Acceptance criteria
- [ ] DL1 `loanPaymentDays` is exported with the signature of the SPEC, and no other new name; imports and source checks stay: met by steps 1
      and 2, checked by `src/loans/planned-payment-days.exports.test.ts` with `pnpm typecheck` (the signature),
      `src/loans/monthly-balances.exports.test.ts` (the names) and `src/loans/amortisation.exports.test.ts` (names, imports, source checks)
- [ ] DL2 PL1 to PL8 give the stated days: met by steps 1 and 2, checked by `src/loans/planned-payment-days.test.ts`
- [ ] DL3 As many days as rows, and the row of a new rate (PL9): met by steps 1 and 2, checked by
      `src/loans/planned-payment-days.agreement.test.ts`
- [ ] DL4 Every `dueDay` and every missing payment day is among the days: met by steps 1 and 2, checked by
      `src/loans/planned-payment-days.agreement.test.ts`
- [ ] DL5 `days` that are not valid throw `TypeError` without a value: met by step 1 (the check comes first) and step 2, checked by
      `src/loans/planned-payment-days.test.ts`
- [ ] DL6 The five properties over generated loans and ranges: met by steps 1 and 2, checked by
      `src/loans/planned-payment-days.properties.test.ts`

## Risks
- Money: a wrong day puts the interest of a row in the wrong income year. Mitigation: the same helpers as the schedule and the payment
  detection, and DL3, DL4 and an independent reference in DL6.
- `missingLoanPayments` has the same start and end of its loop. Accepted: sharing it would change the code of an approved function for two
  lines, and DL4 keeps the two in agreement.
- The source check of `amortisation.exports.test.ts` also reads the new file: no `Date`, no decimal literal, and only `import type` from
  config. The word `Date` is allowed in comments and as part of `IsoDate`.
- The end of the calendar: `range.to` is at most 9999-12-31, so the loop cannot reach a month that `formatDay` cannot write [V] (read in
  `schedule-input.ts`; tests in "the end of the calendar").
- The year 0000 is accepted as a calendar date by the existing date check, and the SPEC does not name it. Nothing is added for it, and no
  test depends on it [U].
- A `term` loan without a valid `start_date` throws the existing `TypeError` of `firstPlannedMonth`. `src/config` refuses such a loan [L].
- `pnpm test -- src/tables-command` ran the whole suite in an earlier task [V] (plan of T208), and the module's `CLAUDE.md` uses that form.
  Mitigation: `pnpm test src/loans`, without `--`.

## Open questions
None

## Check commands
- After step 1: `pnpm typecheck` and `pnpm lint`; they do not depend on each other and can run at the same time. `pnpm check:fast` cannot pass
  before step 2.
- After step 2: `pnpm check:fast`, `pnpm lint`, `pnpm format:check` and `pnpm test src/loans` (about 11 s at plan time).
- Step 3: `pnpm check` before `/end-session`. Of the parts that are run by themselves, the three scanners (`fixtures:check`, `secrets:scan`,
  `public:check`) can run at the same time.
