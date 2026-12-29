# Plan: T143 Loans: read, pick and compare the entered balances

Source: `src/loans/SPEC.md` § Monthly balances, § Acceptance criteria › Monthly balances (T127), § Invariants (T127) and the tables MN, MR,
ML, MY and MC. Approved tests, frozen: `src/loans/monthly-balances.*.test.ts` (seven files), `src/loans/amortisation.exports.test.ts` and
`tests/helpers/monthly-balances.ts`.

State at plan time [V] (local run, 2026-12-29): `pnpm typecheck` passes. In `src/loans` 168 tests in 6 files fail, all on the stubs
("not implemented"), and 940 pass. The four types are in `src/loans/types.ts` already and need no change.

Design: one new internal file, `src/loans/monthly-balances.ts`, with the five functions. It reuses the day helpers of
`src/loans/schedule-input.ts` and `loanScheduleFromConfig`. No existing schedule code changes.

## Steps (at most 7)
1. New file with the argument checks and `createLoanBalance`; `index.ts` re-exports it: `src/loans/monthly-balances.ts`,
   `src/loans/index.ts`. Done when `monthly-balances.entry.test.ts` passes and `pnpm typecheck` is clean.
   - In `index.ts`, replace a stub with a re-export from `./monthly-balances.js` as soon as its function exists. The other stubs stay until
     their step, so the exported names never change.
   - A helper parses a day argument with `parseDay` and throws a `TypeError` with a fixed text, for example "today is not a valid calendar
     date". No message holds a value, an id or a position.
   - `createLoanBalance`: check `today` first (throws). Then in the order of the table: `balance` is null, or `isMoney` and ≥ 0; `day` parses;
     `compareDays(day, today) <= 0`. Return a new object with the four keys, `loanId` from `loan.id`.
   - One predicate for "null or a Money ≥ 0" serves this step and step 2.
2. `readLoanBalances`: `src/loans/monthly-balances.ts`, `src/loans/index.ts`. Done when `monthly-balances.stored.test.ts` passes.
   - `documents` is not an array: `TypeError`. Loop with `for…of`, which also visits a hole in the array; `forEach` would skip it.
   - A type guard checks one document: an object, not null, not an array; exactly the four own keys (`Reflect.ownKeys` length and
     `Object.hasOwn`, as in `src/investments/entries.ts`; write it here, do not import it); `version === 1`; `loanId === loan.id`; the day
     parses; the balance passes the predicate of step 1.
   - Check every document before a result is returned. The first one that is not valid gives exactly `{ kind: "stored-invalid" }`.
   - Put them in a `Map` by day in the given order, so the last one replaces the others, null included. Only after that drop the days with
     null, sort by day into a new array and make new objects with `loanId`, `day` and `balance`.
3. `latestLoanBalance` and `yearEndLoanBalance`: `src/loans/monthly-balances.ts`, `src/loans/index.ts`. Done when
   `monthly-balances.pick.test.ts` passes.
   - A shared check of `balances` runs first in all three functions that take it: an array; every `day` parses; days rise strictly; and, when
     a loan is given, every `loanId` is `loan.id`. It goes through the whole list before anything is computed or returned.
   - `latestLoanBalance` also checks `day`, also for an empty list. It returns the last element that is not after `day`, or null.
   - `yearEndLoanBalance`: `year` must be an integer from 1 to 9999 (named constants). `e` is the newest balance up to 31 December, with that
     day as a `Day`, or through `formatDay`, which pads years below 1000. Null when there is none; `e` when its balance is 0; null when
     `e.day` is before `payment_day` in December of `year`; null when an extra is dated after `e.day` and up to 31 December; else `e`.
   - Do not read `start_date`, `term_months` or `payment_holidays`.
4. `compareLoanBalances`: `src/loans/monthly-balances.ts`, `src/loans/index.ts`. Done when `monthly-balances.compare.test.ts` and
   `monthly-balances.arguments.test.ts` pass.
   - Run the check of step 3 on the whole list first. Then one element per balance: `first`, or the comparison of `b` with the one before.
   - `from.balance` 0: `rows` 0, `expected` 0, `rateSteps` `[]`, and `loanScheduleFromConfig` is not called.
   - Else call `loanScheduleFromConfig(loan, from.balance, from.day, facts)`. A failure gives `no-forecast` with the same error object. Do not
     catch what it throws.
   - `rowOne = rowOneMonth(loan, input.kind, fromDay)`. `rows` is `lastPaymentMonthOnOrBefore(bDay, loan.payment_day) - rowOne + 1`, limited to
     0 up to the number of schedule rows. This is a month count, not money.
   - Before late extras: `balanceAfter` of row `rows`, or `from.balance` when `rows` is 0.
   - Late extras: dated after `rowPaymentDay(rowOne, loan.payment_day, rows)` (after `from.day` when `rows` is 0) and on or before `b.day`.
     Subtract them one at a time with core `subtract`, and take `max(ZERO, …)` after each. Never add them up first.
   - `difference = subtract(b.balance, expected)`; `large = !withinTolerance(b.balance, expected, loan.balance_tolerance_ore)`; `rateSteps` are
     those with `fromRow <= rows`, unchanged.
5. Clean up the interface and run the invariants: `src/loans/index.ts`, `src/loans/monthly-balances.ts`. Done when all of
   `pnpm exec vitest run src/loans` passes and `pnpm lint` is clean.
   - `index.ts` holds only re-exports again: no `import type`, no `eslint-disable`, no stub, and its header comment no longer calls the
     functions an interface.
   - Read the new file once against comparison rules 1 to 7 and "Thrown errors".
   - If a test fails and the code follows the SPEC, stop and report it. No test, helper or expected value is changed.
6. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - Confirm with `git diff 10045ec --stat` that no test, helper, fixture, SPEC or existing schedule file changed.

## Files to touch
- `src/loans/monthly-balances.ts`: new; the five functions and their internal helpers.
- `src/loans/index.ts`: re-exports in place of the stubs; the imports and the lint comment of the interface go.
- `docs/tasks/T143-loans-monthly-balances.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/loans/types.ts`, `schedule-from-config.ts`, `schedule-input.ts`, `dated-plan.ts`, `row-rates.ts`, `planned.ts`,
`amortisation.ts`, `src/loans/SPEC.md`, `src/config/`, `src/store/`, every test and helper, `package.json`.

## Acceptance criteria
- [ ] MB1 Exports and imports: met by steps 1 to 5, checked by `monthly-balances.exports.test.ts`, `amortisation.exports.test.ts` and
      `pnpm typecheck`.
- [ ] MB2 New entry: met by step 1, checked by `monthly-balances.entry.test.ts`.
- [ ] MB3 Refusals: met by step 1, checked by `monthly-balances.entry.test.ts`.
- [ ] MB4 Which entry counts: met by step 2, checked by `monthly-balances.stored.test.ts`.
- [ ] MB5 Stored documents that are not valid: met by step 2, checked by `monthly-balances.stored.test.ts`.
- [ ] MB6 `latestLoanBalance`: met by step 3, checked by `monthly-balances.pick.test.ts`.
- [ ] MB7 `yearEndLoanBalance`: met by step 3, checked by `monthly-balances.pick.test.ts`.
- [ ] MB8 Payment days: met by step 4, checked by `monthly-balances.compare.test.ts`.
- [ ] MB9 Interest, rates and holidays: met by step 4, checked by `monthly-balances.compare.test.ts`.
- [ ] MB10 Extras: met by step 4, checked by `monthly-balances.compare.test.ts`.
- [ ] MB11 First, no forecast, ended and tolerance: met by step 4, checked by `monthly-balances.compare.test.ts`.
- [ ] MB12 Wrong arguments and properties: met by steps 1 to 5, checked by `monthly-balances.arguments.test.ts` and
      `monthly-balances.properties.test.ts`.

## Risks
- Money, an extra counted twice or never: the limit between "on a counted row" and "late" must be the same payment day that
  `src/loans/dated-plan.ts` uses. So take `rowOneMonth`, `lastPaymentMonthOnOrBefore` and `rowPaymentDay` from `schedule-input.ts`, and write no new
  month rule. MC14 to MC19 and the property for the payment form check it.
- Money, overflow: the sum of late extras can leave the safe range, and core `add` throws then [V] (repository source). Each single
  subtraction of two amounts ≥ 0 stays inside it, and so does `difference`.
- Row 1 can be long after `from.day` for a loan with a term, when the first payment is later. The count is then below 0 before it is limited
  to 0. MC8 checks it.
- The schedule can end before `b.day`: without the upper limit, `rows` would point past the last row. MC24 checks it.
- A stored balance that is not valid must not be skipped quietly: an older balance would count without notice. Step 2 refuses the whole call.
- Privacy: a balance, a day or an id in an error message could reach a log. All texts are fixed; MB12 checks it.
- The source checks of A16 search the code for words: no identifier `Date` on its own (`IsoDate` is fine), no decimal literal, and config
  imported with `import type` only.
- B11 and B14 of `src/actual-sync`, and `pnpm format:check` as a whole on a placeholder file, fail in the AI sandbox only [V] (`docs/STATUS.md`, task
  file). `pnpm check` stops at the first failing part, so the parts are run separately; see below.

## Open questions
None

## Check commands
- `pnpm check:fast` after each step, or `pnpm exec vitest run src/loans` for this module only (about 5 seconds).
- `pnpm check` before `/end-session`. Where the sandbox failures stop it, run its parts separately and report each result: `typecheck`, `lint`,
  `test`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`, and `pnpm exec biome ci src tests` for the format. The
  light parts do not depend on each other and can run at the same time; run `test` and `test:tools` one after the other, because a
  timing test (PE5) has failed under load before.
