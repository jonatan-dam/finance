# Plan: T173 Planner baseline: read the stored data and make the debts

Source: `src/planner-baseline/SPEC.md` § Reading and debts (RD1 to RD12, E4 to E7, the invariants) and its approved test files. The types in `types.ts` are complete, and `index.ts` has a stub of both functions; the tests
are frozen. The two parts do not depend on each other: `baselineDebts` first, then `readBaselineData`.

## Steps (at most 7)
1. The debts: new file `src/planner-baseline/debts.ts`, and `index.ts`. Done when `planner-baseline.debts.test.ts` and `planner-baseline.debts.properties.test.ts` pass.
   - Check the arguments before any debt is made, `today` first, with `isValidDay` of `months.ts`. Then `balances`: as many as `loans`, with the same id at each place; and in each entry a balance of that loan, an amount
     that `isMoney` accepts and that is at least 0, a valid day, and days that rise strictly (valid days compare as text). `TypeError` with fixed messages: `today: …` and `balances: …`. The first never has the word
     "balances" and the second never has "today", and neither has an id, a day or an amount.
   - One internal function per loan gives a `LoanDebt` or a `NoDebtReason`, with the lines of the table in § Debts from the loans in their order. `baselineDebts` puts the answers in the two lists.
     - Line 1: `latestLoanBalance(balances, today)` is null. Line 2: its balance is 0, before any rate is looked up.
     - Line 3: `resolveLoanRate(loan.rate, today, facts)` fails, or `rateSign` of its rate is below 0. The day is `today`, not the day of the balance.
     - Line 4: `scheduleInputFromConfig` with the balance, the rate and `today` gives `term-ended`.
     - Then the second call, with the day of the balance as `asOf`: the debt is made from this answer. Do not take the months of the first call.
     - Any other error of the two calls cannot occur after these checks. Throw an `Error` with a fixed message for it, and never turn it into a reason: a wrong reason would hide a fault.
   - The fields of the debt are as in § Debts from the loans. `rate` is the whole answer of `resolveLoanRate`, so its label is copied. `principal_ore` is not read anywhere.
   - Line 5: build the schedule from the finished `Debt`, as `currentSchedule` in `src/planner/debts.ts` does, and without conventions. Do not pass `conventions` of the schedule input: that would bring in
     `max_schedule_rows` and `interest_rounding`. An error, or a `RangeError` thrown by this one call, gives `no-schedule`. Put the `try` around this call only, and throw every other exception again.
   - `index.ts`: `export { baselineDebts } from "./debts.js";` in place of its stub.
2. The reading: new file `src/planner-baseline/read.ts`, and `index.ts`. Done when all tests in `src/planner-baseline` pass, and `pnpm typecheck` and `pnpm lint` too.
   - One helper for every read gets the `part`, the `id` and a call. It awaits the call inside a `try`; an error of the kind `stored-invalid` gives `stored-invalid`, and any other error or exception gives `storage`. It
     makes a new error object with `kind`, `part` and `id` only, and passes on no message or cause. `store.imports` and `store.loanBalances` are read inside the call, so that nothing can throw outside the `try`.
   - Three plain loops with `await`, never `Promise.all`: for each account `storedImportedTo` and then `storedRecords`; for each loan `loanBalances.list` and then `readLoanBalances`, both in one call of the helper; for each
     account of kind `credit_card` `readStoredBalances`. Return at the first failure. The records are read also when the imported day is null.
   - `readStoredBalances` gives no `MoneyResult`. Its `error` becomes `storage` for the code `storage`, and `stored-invalid` for every other code.
   - A pure function makes the `CardBalance`: of the balances whose type is `rules.balanceType`, the one with the highest `number` (compared as a number); `owed` is its amount, with core `negate` for `owed_negative` (it gives
     0 for 0, never -0). None gives `no-balance`. `unknown` keeps its reason, and `no-usable-balance` becomes `no-balance`. `rules.from`, `rules.toleranceOre`, `importedTo` and `referenceDate` are not read.
   - `index.ts`: `export { readBaselineData } from "./read.js";` in place of its stub. Remove the imports that only the stubs used, and the comment `eslint-disable @typescript-eslint/no-unused-vars`.
3. The comment above `readStoredBalances`: `src/reconcile/check-actual.ts`. Done when `git diff` of that file shows this one line and nothing else.
   - Copy it word for word from `src/push-command/SPEC.md` § Balance in Actual: "Called before its records are read when the two are compared." in place of "Called before its records are read."
4. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - Read `debts.ts` once next to the table of § Debts from the loans, and `read.ts` next to the two tables of § Reading.
   - `git diff --stat e1a7907 -- src tests data config` names only the four files in `src/` under Files to touch.

## Files to touch
- `src/planner-baseline/debts.ts`: new, internal; `baselineDebts`.
- `src/planner-baseline/read.ts`: new, internal; `readBaselineData`.
- `src/planner-baseline/index.ts`: the two stubs become re-exports, and the lint exception goes.
- `src/reconcile/check-actual.ts`: one comment line.
- `docs/tasks/T173-baseline-reading-debts.md` (Progress, Decisions) and `docs/STATUS.md` at `/end-session`.

Not touched: `build.ts`, `months.ts` and the other files of `buildBaseline` (the task excludes them; `isValidDay` is exported from `months.ts` already), `types.ts`, every SPEC and `CLAUDE.md`, all tests and helpers, every other
module, `data/`, `config/`, `package.json`.

## Acceptance criteria
- [ ] RD1 One entry per account, loan and card, in config order, as the stored data says: met by step 2, checked by `planner-baseline.reading.test.ts`.
- [ ] RD2 The order of the store calls, one at a time, and no other call: met by step 2, checked by `planner-baseline.reading.test.ts`.
- [ ] RD3 Each failure of a store call gives `storage` with its `part` and `id`: met by step 2, checked by `planner-baseline.reading.test.ts`.
- [ ] RD4 Stored data that is not valid gives `stored-invalid` with its `part` and `id`: met by step 2, checked by `planner-baseline.reading.test.ts`.
- [ ] RD5 An import between two store calls: met by step 2 (the imported day before the records), checked by `planner-baseline.reading-store.test.ts`.
- [ ] RD6 The balance of a card (E4): met by step 2, checked by `planner-baseline.reading.test.ts`.
- [ ] RD7 The first line that applies decides: met by step 1, checked by `planner-baseline.debts.test.ts`.
- [ ] RD8 Each field of a debt, and the months on the day of the balance (E5): met by step 1, checked by `planner-baseline.debts.test.ts`.
- [ ] RD9 The rate of `today`, with its fact and label (E6): met by step 1, checked by `planner-baseline.debts.test.ts`.
- [ ] RD10 `term-ended` and `no-schedule` (E5): met by step 1, checked by `planner-baseline.debts.test.ts`.
- [ ] RD11 Wrong use throws `TypeError` without a value, `today` first, and no argument is changed: met by step 1, checked by `planner-baseline.debts.test.ts`.
- [ ] RD12 E7 from a store, the exported names and the imports: met by steps 1 and 2, checked by `planner-baseline.reading-store.test.ts`, `planner-baseline.imports.test.ts` and `planner-baseline.reading.exports.test.ts`
      (the types, by `pnpm typecheck`).
- [ ] Each invariant of the second part has a test that passes: met by steps 1 and 2, checked by `planner-baseline.debts.properties.test.ts`, `planner-baseline.reading.test.ts` and `planner-baseline.reading-store.test.ts`.
- [ ] § Errors and wrong use of the SPEC fits the code of T170: done in the spec phase, checked by `planner-baseline.wrong-records.test.ts`, which passes already.
- [ ] The comment in `src/reconcile/check-actual.ts`: met by step 3, checked by its `git diff`. The other texts of § Text of other modules that changes were amended in the spec phase.

## Risks
- Money: two days are easy to mix up. The rate and `term-ended` use `today`, and the remaining months use the day of the balance. RD8 to RD10 check each of them.
- Money: a `try` that covers more than the schedule would turn a fault into `no-schedule`. RD10 has a test that what `scheduleInputFromConfig` throws propagates; that the other exceptions of the schedule functions
  propagate has no test [U], so read this place again in step 4.
- The import test counts `import { type X }` as loading the module [V] (read in the test). Use `import type { … }` for every type of another module, and load only the functions of `src/planner-baseline/CLAUDE.md` § Imports.
- The same file refuses the words `Date`, `Intl`, `process`, `performance`, `crypto` and `console` in code, also inside a text [V]. "date" in lower case is fine.
- A few lines repeat `currentSchedule` of `src/planner`, which its index does not export [V]; only types may come from there. If the planner changes how it builds a schedule, this copy must follow. A comment in `debts.ts`
  names the other file, and the test of E5 runs the planner on the debts.
- The tests phase recommended that the implement phase changes the sentence "worked out by hand and not run [L]" in `src/planner-baseline/SPEC.md`. The coding role may not write a SPEC [V] (read in the role settings). The
  sentence is careful, not wrong about behaviour, so it stays. Follow-up: the spec phase of T174, which works on the next part, says that E4 to E7 now run as tests. [U]
- Before any code, 180 of the 474 tests of this module fail, all of them waiting for the code [V] (run in the plan phase). Outside the module, only B11 and B14 of `src/actual-sync` fail (9 tests), in the AI sandbox only
  (`docs/STATUS.md`). Report them as such; no other failure is expected.
- `pnpm check:fast` runs the new tests, so it cannot pass before step 2 is done. A session that has to stop earlier ends as `partial`.
- `pnpm check` joins its parts with `&&`, so in the sandbox it stops at B11 and B14 and does not reach the parts after the tests [V] (read in `package.json`). Run those parts by themselves too.
- `docs/STATUS.md` has 60 lines, the most it may have [V]. Change lines at `/end-session`, do not add any.

## Open questions
None

## Check commands
- After steps 1 and 2: `pnpm exec vitest run src/planner-baseline` (about 2 s), `pnpm typecheck` and `pnpm lint`, at the same time. `pnpm test -- src/planner-baseline` ran the tests of every module in the plan phase, about
  40 s [V].
- After step 3: `pnpm check:fast`.
- Before `/end-session`: every part of `pnpm check`. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check` do not depend on each other and can run at the same
  time; then `pnpm test`, `pnpm test:tools` and `pnpm test:golden`, one after the other, because the full suite uses all cores.
