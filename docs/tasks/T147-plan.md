# Plan: T147 Loans: find, divide and add up the payments on a loan

Source: `src/loans/SPEC.md` § Payment detection, § Acceptance criteria › Payment detection (T129), § Invariants (T129) and the tables PF, PD,
PS, PM and PT. Approved tests, frozen: `src/loans/payment-detection.*.test.ts` (seven files), `src/loans/amortisation.exports.test.ts`,
`src/loans/monthly-balances.exports.test.ts`, `tests/helpers/payment-detection.ts` and `tests/helpers/payment-detection-cases.ts`.

State at plan time [V] (local run, 2026-12-29): `pnpm typecheck` passes. In `src/loans` 224 tests fail, the number that the tests phase recorded for
the stubs. The nine types are in `src/loans/types.ts` already and need no change.

Design: four new internal files, so that each rule stands in one place.

- `planned-days.ts`: the planned payment days without an end, day numbers, due days, full holidays. Used by all three functions that need days.
- `payment-matchers.ts`: how one record compares with the rules of one loan. The only code that reads texts of a record.
- `payment-detection.ts`: `findLoanPayments`, `missingLoanPayments`, `totalLoanPayments`.
- `payment-division.ts`: `divideLoanPayments`.

The month rules of `schedule-input.ts` and the checks of `monthly-balances.ts` are reused, not written again. How a schedule or a comparison is
computed does not change.

## Steps (at most 7)
1. Shared helpers: `src/loans/planned-days.ts`, `src/loans/schedule-input.ts`, `src/loans/monthly-balances.ts`. Done when `pnpm typecheck` is clean and
   the tests of `src/loans` that passed before still pass (still exactly 224 failures).
   - `schedule-input.ts`: take the rule "annuity with `monthly_payment_ore`" out of `scheduleInputFromConfig` into an exported `fixedPaymentOf(loan)`, which
     gives the payment or null, and call it there. A loan is a `payment` loan when it is not null, else a `term` loan. Nothing else in the function changes.
   - `monthly-balances.ts`: only add `export` to `dayArgument`, `checkedBalances` and `newestUpTo` (and the type `DatedBalance`). `index.ts` does not export them.
   - `planned-days.ts`, `dayNumber(day)`: an integer that grows by 1 a day, with the days-from-civil arithmetic of `src/ingest/dates.ts`. Write it here; an
     import from `src/ingest` is not allowed.
   - `firstPlannedMonth(loan)`: `firstPaymentMonthOnOrAfter(start_date)` for a `term` loan, else the month index of 0000-01. The last month is that of
     9999-12. When the first is after the last, the loan has no planned payment day.
   - `dueMonth(loan, day)`: `m = lastPaymentMonthOnOrBefore(day)`, raised to the first month; when `m + 1` is after the last month, it is `m`. Else `m`
     when `2 * n(day) <= n(D of m) + n(D of m + 1)`, and `m + 1` otherwise. So a tie gives the earlier one.
   - `inFullHoliday(loan, D)`: a holiday of kind `full` with `from <= D <= to`.
2. `findLoanPayments`: `src/loans/payment-matchers.ts`, `src/loans/payment-detection.ts`, `src/loans/index.ts`. Done when
   `payment-detection.find.test.ts` passes.
   - In `index.ts`, replace a stub with a re-export as soon as its function exists. The other stubs stay until their step.
   - Checks, in this order and all before any matching: both lists are arrays; no two records have the same `accountId` and `id`, with a `Set` of ids for each
     account (never the two texts joined); every record that is read by at least one loan has a `bookingDate` that parses.
   - Leave out loans without a planned payment day first: no record is read for them.
   - Each matcher gives `fits`, `differs` or `not-found`. A config value that is empty after its rewriting is `not-found`, before anything else is read.
     Read a field with `Object.hasOwn`; null and a value that is empty after the rewriting are no value.
   - Account: remove white space, `.` and `-`, upper case, then `NO` and 13 digits (ASCII, whole text) becomes the last 11 digits.
   - KID: search with `indexOf`, and go on 1 position after each place that does not fit. Test the characters before and after with `\p{L}` and `\p{N}` and the
     flag `u`, on slices of 2 code units, so a character of two code units counts too. Never build a pattern from the config value.
   - Name: NFC, lower case, runs of white space to one space, trimmed. No name value: read the description, and "does not hold it" is then `not-found`.
   - Combine as in the table of the SPEC, matchers in the order `payee_account`, `kid`, `payee_name_contains`. Sort new arrays: by day, `payment` before
     `return`, `accountId`, `recordId`; candidates by `loanId`. Compare texts with `<`, never `localeCompare`.
   - Copy only ids, kind, day, due day, amount (core `abs`) and matcher names into the result, never a text.
3. `divideLoanPayments`: `src/loans/payment-division.ts`, `src/loans/index.ts`. Done when `payment-detection.divide.test.ts` passes.
   - Check `balances` with `checkedBalances(balances, loan)` and that `payments` is an array. Then take the elements of this loan, in the given order.
   - `from` is the newest balance *before* `payment.day`. A new `from` starts a new group with `b = from.balance`, `u = 0` and no reason.
   - For each element: a return gives `return` and, when the group has no reason yet, sets it to `after-return`. A payment without a balance gives
     `no-balance`. A payment in a group with a reason gets that reason, and nothing is computed. Else move the periods on to the month of its `dueDay`.
     This order gives the "place in `payments`" rule of PS20 without a look ahead.
   - First period: the smaller of `rowOneMonth(loan, kind, from.day)` and the month of the first `dueDay`. Then one month at a time, also without a payment.
   - Opening a period: the fee owed is set to `fees_per_payment_ore`, and `u` grows by `monthlyInterest(b, rate, interest_rounding)`. When a `payment` of this
     loan with this `dueDay` is dated on or before `from.day`, the fee owed is 0 and nothing is added. When `b` is 0 no interest is added. In both cases no
     rate is looked up. Then, when `inFullHoliday(D)`, add `u` to `b` and set `u` to 0.
   - Rate: `resolveLoanRate` on `from.day` for the first period, else on `nextDay` of the payment day before. Not found or below 0 (`rateSign`): the reason
     becomes `no-rate`.
   - Parts: core `min` and `subtract`, in the order fee, interest, principal. Compare the principal with `b` before any state changes; above it, the reason
     becomes `above-balance`.
4. `missingLoanPayments` and `totalLoanPayments`: `src/loans/payment-detection.ts`, `src/loans/index.ts`. Done when
   `payment-detection.missing.test.ts`, `payment-detection.totals.test.ts` and `payment-detection.arguments.test.ts` pass.
   - One helper checks `days` with `dayArgument`, and that `from` is not after `to`. All checks run first, also for a loan without a planned payment day.
   - Missing: go through the planned months whose `D` is in `days`, from the first planned month to the last. The first day of `D` is
     `floor((n(previous D) + n(D)) / 2) + 1` and the last one `floor((n(D) + n(next D)) / 2)`; both must be in `days`. The first `D` of a `term` loan needs
     no earlier day. At the ends of the calendar the limits are 0000-01-01 and 9999-12-31.
   - Leave out a `D` that is the `dueDay` of a `payment` of this loan, that is in a full holiday, or whose newest balance on or before it is 0.
   - Totals: choose by `payment.loanId` and `payment.day`, both ends included. Add with core `add`, so a sum outside the safe range throws. A return is
     added to `returned` only. `not-divided` is added to `undivided` and `paid`. `unclear` is a plain count.
5. Clean up the interface and run the invariants: `src/loans/index.ts` and the four new files. Done when all of `pnpm exec vitest run src/loans` passes and
   `pnpm lint` is clean.
   - `index.ts` holds only re-exports again: no `import type`, no `eslint-disable`, no stub, and its header comment no longer calls the functions an interface.
   - Read the new files once against § Division rules, § Missing payments and § Thrown errors of payment detection.
   - If a test fails and the code follows the SPEC, stop and report it. No test, helper or expected value is changed.
6. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - Confirm with `git diff d21edc1 --stat` that no test, helper, fixture or SPEC changed.

## Files to touch
- `src/loans/planned-days.ts`: new; planned payment days, day numbers, due days, full holidays.
- `src/loans/payment-matchers.ts`: new; the three matchers and what they give together.
- `src/loans/payment-detection.ts`: new; `findLoanPayments`, `missingLoanPayments`, `totalLoanPayments`.
- `src/loans/payment-division.ts`: new; `divideLoanPayments`.
- `src/loans/schedule-input.ts`: `fixedPaymentOf` taken out of `scheduleInputFromConfig`; same behaviour.
- `src/loans/monthly-balances.ts`: `export` on three internal helpers and one type; same behaviour.
- `src/loans/index.ts`: re-exports in place of the stubs; the imports and the lint comment of the interface go.
- `docs/tasks/T147-loans-payment-detection.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/loans/types.ts`, `src/loans/SPEC.md`, the other schedule files, `src/config/`, `src/ingest/`, every test and helper, `package.json`.

## Acceptance criteria
- [ ] LP1 Exports and imports: met by steps 1 to 5, checked by `payment-detection.exports.test.ts`, `amortisation.exports.test.ts`,
      `monthly-balances.exports.test.ts` and `pnpm typecheck`.
- [ ] LP2 Matchers: met by step 2, checked by `payment-detection.find.test.ts`.
- [ ] LP3 Not certain: met by step 2, checked by `payment-detection.find.test.ts`.
- [ ] LP4 Which records: met by step 2, checked by `payment-detection.find.test.ts`.
- [ ] LP5 Due day: met by steps 1 and 2, checked by `payment-detection.find.test.ts`.
- [ ] LP6 Division: met by step 3, checked by `payment-detection.divide.test.ts`.
- [ ] LP7 Fee, rates and holidays: met by step 3, checked by `payment-detection.divide.test.ts`.
- [ ] LP8 Not divided: met by step 3, checked by `payment-detection.divide.test.ts`.
- [ ] LP9 Missing payments: met by step 4, checked by `payment-detection.missing.test.ts`.
- [ ] LP10 Totals: met by step 4, checked by `payment-detection.totals.test.ts`.
- [ ] LP11 Wrong arguments and privacy: met by steps 2 to 4, checked by `payment-detection.arguments.test.ts`.
- [ ] LP12 Properties: met by steps 1 to 5, checked by `payment-detection.properties.test.ts` and `payment-detection.arguments.test.ts`.

## Risks
- Money, a payment given to the wrong loan: what is not certain must stay unclear. No shortcut for "only one candidate" and no preference for more matchers.
  PF7 to PF9 check it.
- Money, interest counted twice or never: the periods must be those of the forecast. So take the months and days from `schedule-input.ts` and the interest from
  `monthlyInterest`. The property "it agrees with the forecast" checks it over 1000 cases.
- Money, a period that was paid before the balance: without that check PS3 charges its fee and interest again. Only a `payment` counts, never a return.
- Money, a balance on the day of a payment: `from` is strictly before `payment.day` here, but "on or before" in `missingLoanPayments` and in the paid-period check.
  PS4, PS12 and PM5 check it.
- Overflow: core `add` throws a `RangeError` when capitalised interest leaves the safe range [V] (repository source). It must not be caught.
- The change in `schedule-input.ts` touches approved code. It is a pure extraction, and all earlier tests of `src/loans` must pass right after step 1.
- Privacy: messages are fixed texts without a value, an id or a position. The tests refuse some parts of words too, for example `loan-` and `acc-`, so
  write "a payment", not "loan-payment". LP11 checks it.
- The source checks of A16 search the code for words: no `Date` on its own (`IsoDate` is fine), no decimal literal, no `Math.round`, and config imported
  with `import type` only.
- Work: a payment long after its balance makes one step for each month. The calendar limits this to about 120 000 steps for one group.
- The form of a Norwegian IBAN (fact `payments.norway.iban_format`) is [?]. The SPEC says what happens if it is otherwise: the payment is not recognised and
  is reported as missing. Not blocking.
- B11 and B14 of `src/actual-sync` fail in the AI sandbox only [V] (`docs/STATUS.md`). `pnpm check` stops at the first failing part, so the parts are run
  separately; see below.

## Open questions
None

## Check commands
- `pnpm check:fast` after each step, or `pnpm exec vitest run src/loans` for this module only.
- `pnpm check` before `/end-session`. Where the sandbox failures stop it, run its parts separately and report each result: `typecheck`, `lint`, `format:check`,
  `test`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`. If `format:check` fails only on a placeholder file of the
  sandbox, use `pnpm exec biome ci src tests`.
