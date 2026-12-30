# Plan: T165 Loans: compare a year's debt and interest with the pre-filled tax return

Source: `src/loans/SPEC.md` § Year-end check, YC1 to YC12, YE1 to YE28 and the T153 invariants. Approved tests, frozen: every `*.test.ts` in `src/loans/`, and everything in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-30): in `src/loans`, 79 of 1433 tests fail, all in five of the six `year-end-check.*.test.ts` files, because `checkLoanYear` is a stub. The eight
types are already in `types.ts` and exported. `pnpm typecheck` and `pnpm lint` pass.

## Steps (at most 7)
1. Share the rules that exist, without a change in behaviour: `monthly-balances.ts`, `payment-detection.ts`, `payment-division.ts`. Done when `pnpm typecheck` and `pnpm lint` pass and every test in `src/loans` that passed before still passes.
   - `monthly-balances.ts`: move the check of the year out of `yearEndLoanBalance` into an exported `checkedYear(year)`, with the same message.
   - `payment-detection.ts`: export `checkedDays`.
   - `payment-division.ts`: take the first month of a group out of `startGroup` as an exported function of the loan, the day of `from` and the due day of the group's first payment. Export `monthOf`.
   - `periodRate` is exported too. It takes the day of `from` and the first month instead of a `Group`, and returns the whole `ResolvedRate` or null; `openPeriod` uses its `annualRate`.
   - None of these goes into `index.ts`.
2. The first and the last day of a payment day: `planned-days.ts`. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 5.
   - `lastDayOf(loan, month)`: from `plannedDay`, `nextDay` until the day number is `lastDayNumberOf`. That is at most 16 steps, or to 31 December for December 9999. No new calendar arithmetic is needed.
   - `firstDayOf(loan, first, month)`: `nextDay` of `lastDayOf` of the month before. For `month === first` it is the payment day itself for a `term` loan and `FIRST_ISO_DAY` for a `payment` loan, as `missingLoanPayments` has it.
3. The interest of one loan: new file `src/loans/year-end-interest.ts`, pure. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 5.
   - Input: the loan, its balances, the year, its payments and the facts. `unknown` payments pass their reason on.
   - `interest`, `fee` and three gaps come from one call of `totalLoanPayments` for 1 January to 31 December. No amount is added up here.
   - Own estimates: the `estimated` divisions with this loan's id. Those of the year are chosen by `payment.day`, never by `dueDay`.
   - Needed months: from the first payment day on or after 1 January, or after the earliest `from.day` when that is before the year; never before `firstPlannedMonth`; to the last payment day up to 31 December. With `firstPlannedMonth` null, or no month in the range, there are none.
   - Needed days: 1 January of the year and of the next year, made wider by `firstDayOf` the first needed month and `lastDayOf` the last one, and never after `LAST_ISO_DAY`.
   - `missing`: `missingLoanPayments` with the payments of all divisions and the given `days`, kept only where the day is in the needed months. Not called with `days` null.
   - The gaps are made in the order of the table, each only when it holds. `no-estimate` when there is no own estimate in the year and at least one gap.
   - Rates: for each `from.day` of the year's estimates, ascending, the months from the group's first one to that of the due day of its last estimate in the year, each with `periodRate`. Null is skipped. Each fact id is kept once, at its first place, and a config rate once.
   - The group's first payment is the first own estimate with that `from.day` **of any year**, not only of this one. If the group began with something that is not estimated, no later payment of it is, so this is enough.
4. The debt, the checks and the sums: new file `src/loans/year-end-check.ts`, pure. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 5.
   - Checks first, for all loans: the year; `loans` is an array and not empty; no id twice; for each loan `checkedBalances`, then for `read` payments both arrays and `checkedDays` when `days` is not null. Fixed messages without a value.
   - Then the figures, `debt` before `interest`: null, or `isMoney` and not below 0. Only after that is anything added up, so a `RangeError` never comes before a refused figure.
   - Debt: `yearEndLoanBalance`. When it is null, `newestUpTo` 31 December tells `no-balance` from `payment-after`.
   - `recordsAfter`: the loan's divisions of every kind, and the unclear records with the loan among their candidates, dated after `balance.day` and up to 31 December (see Open questions).
   - One helper adds up a list of amounts with core `sum`, or gives null when one is null. One helper gives `subtract(sum, figure)`, or null when either is null. Both parts of the result use both.
5. Export: `index.ts`. Done when `pnpm test src/loans` is green and `pnpm check:fast` passes.
   - Replace the stub by `export { checkLoanYear } from "./year-end-check.js";` and remove the three type imports that only the stub used, so the file has only re-exports again.
6. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part. Then run the later parts separately and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, SPEC, type, fact or `package.json`.

## Files to touch
- `src/loans/monthly-balances.ts`: `checkedYear`, used by `yearEndLoanBalance`.
- `src/loans/payment-detection.ts`: `export` on `checkedDays`.
- `src/loans/payment-division.ts`: the first month of a group, `monthOf` and `periodRate` are exported.
- `src/loans/planned-days.ts`: `firstDayOf` and `lastDayOf`.
- `src/loans/year-end-interest.ts` (new): interest, gaps, needed days and rates of one loan.
- `src/loans/year-end-check.ts` (new): `checkLoanYear`, with the checks, the debt and the sums.
- `src/loans/index.ts`: the re-export instead of the stub.
- `docs/tasks/T165-loans-year-end-check.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `types.ts`, `SPEC.md` and `CLAUDE.md` of the module, every other module, `data/`, `package.json`, and every test file and helper.

## Acceptance criteria
YC1 to YC12 as in the task file. The test files are in `src/loans/`.
- [ ] YC1 Exports and imports: met by steps 1 to 5, checked by `year-end-check.exports.test.ts`, `amortisation.exports.test.ts`, `monthly-balances.exports.test.ts` and `pnpm typecheck`.
- [ ] YC2 Comparison: met by steps 3 to 5, checked by `year-end-check.compare.test.ts`.
- [ ] YC3 Refused figures: met by step 4, checked by `year-end-check.compare.test.ts`.
- [ ] YC4 Several loans: met by step 4, checked by `year-end-check.compare.test.ts`.
- [ ] YC5 Debt: met by step 4, checked by `year-end-check.debt.test.ts`.
- [ ] YC6 Gaps: met by step 3, checked by `year-end-check.interest.test.ts`.
- [ ] YC7 Needed days: met by steps 2 and 3, checked by `year-end-check.interest.test.ts`.
- [ ] YC8 Unknown and 0: met by step 3, checked by `year-end-check.interest.test.ts`.
- [ ] YC9 The day of the payment decides: met by step 3, checked by `year-end-check.interest.test.ts`.
- [ ] YC10 Fee and rates: met by steps 1 and 3, checked by `year-end-check.interest.test.ts`.
- [ ] YC11 Wrong arguments and privacy: met by steps 1, 3 and 4, checked by `year-end-check.arguments.test.ts`.
- [ ] YC12 Properties: met by steps 1 to 5, checked by `year-end-check.properties.test.ts` and `year-end-check.arguments.test.ts`.
- [ ] The earlier criteria of the module still hold: checked by its other test files.

## Risks
- Money: step 1 changes code that divides payments. It only moves code; the `payment-detection.*.test.ts` and `monthly-balances.*.test.ts` files must pass before step 2 starts.
- A copy of the period or rate rule could drift from the division, and `rates` would then name a rate that was not used. Step 1 shares the rule instead.
- An unknown amount could become 0, for example through a sum that starts at 0. The one helper of step 4 gives null for a list with a null, and the tests check both sums.
- A group that began in the year before: taking its first payment only from this year would lose a period of a late payment. Step 3 looks at all years. The tests have a late first payment and a group from the year before, but not both in one example with a fixed value [U], so the code review reads this line.
- Edges of the calendar: `nextDay` of 9999-12-31 is no ISO date. Only the needed days can come near it, and they are cut at `LAST_ISO_DAY`; a test covers the years 1 and 9999.
- Privacy: divisions and unclear records hold record and account ids. The result takes only amounts, days, counts, the entered balances and rates from them.
- What the tax return counts stays [?] (facts `tax.return.loan_figures`, `tax.return.loan_interest_basis`, `tax.return.joint_loans`). No rule depends on it.
- No new dependency, fact, config option or host; no rate, limit or tax value.
- Only in the AI sandbox: `pnpm format:check` fails on the placeholder `.mcp.json`, with no other finding [V] (local run, 2026-12-30), and 9 tests in `src/actual-sync` fail [L] (plan of T164). Stage files by name, because of the placeholders.

## Open questions
- A balance of 0 from an earlier year counts for 31 December. Does `recordsAfter` then also count records between that balance and 1 January? § The debt says every record after `balance.day` up to 31 December; the comment on the type says "records after that day in the year". No test decides it. Recommended: yes, count all of them, as § The debt says. The rule has more weight than the comment, and a record after a balance of 0 is a reason for doubt in any year. Step 4 is written this way. [U]

## Check commands
- `pnpm typecheck` and `pnpm lint` after each step; `pnpm test src/loans` after steps 1 and 5; `pnpm check:fast` after step 5 (it cannot pass earlier).
- `pnpm test src/loans/payment-detection src/loans/schedule`, `pnpm test src/loans/amortisation src/loans/monthly-balances` and `pnpm test src/loans/year-end-check` do not depend on each other and can run at the same time.
- `pnpm check` before `/end-session`.
