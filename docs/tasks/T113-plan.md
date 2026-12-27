# Plan: T113 Reconcile: compare Actual's cleared balance with the bank's stored balance

Source: `src/push-command/SPEC.md` § Balance in Actual ("What is compared", "Result", "Wrong input", "Reading and checking"), BA1 to BA7, the
invariants for `compareWithActual` and the rows J1 to J20; `src/reconcile/SPEC.md` § Balance in Actual, which refers to it. Approved tests,
frozen: every `*.test.ts` in `src/reconcile`, `tests/helpers/` and `fixtures/reconcile/`.

State at plan time [V] (local run, 2026-12-27): `src/reconcile` has 482 tests, 147 fail, all in the five new test files that call the three
stubs in `src/reconcile/index.ts`. `pnpm typecheck` passes. The seven types are already in `src/reconcile/types.ts` and exported.

## Steps (at most 7)
1. Make the rules of the balance check usable from a second file: `src/reconcile/compare.ts`. Done when `pnpm typecheck` passes and the
   `compare-balances*.test.ts` files are still green.
   - Add `export` to `checkInput`, `exactMoney`, `byNumber`, `usedBalances` and `within`. `index.ts` does not export them.
   - Take the line that turns the sign round out of `openGaps` into a small exported helper, for example
     `signedAmount(balance, sign): bigint`, and use it there.
   - Give `exactMoney` a second parameter with the argument names of its message, default `"balances and records"`, because in the new
     comparison `cleared` can be the cause too. The message for the balance check stays as it is.
   - Nothing else in this file changes: no rule, no order of checks, no result.
2. The pure comparison: new file `src/reconcile/compare-actual.ts` with `compareWithActual`. Done when `pnpm typecheck` passes.
   - First `checkInput(input)`, then `RangeError` when `cleared` is not a safe integer. Use `Number.isSafeInteger`, not `isMoney`: the SPEC
     asks only for a safe integer, and `isMoney` also refuses `-0`. No message holds a value.
   - Usable balances: `usedBalances` with both lists sorted by `byNumber`, then keep those with `day >= startDate` (rule 5). Rule 5 comes after
     the four rules and never removes a record: records from before `startDate` count.
   - `n` is the last one and `p` the one before it. No `n`: `{ kind: "unknown", reason: "no-usable-balance" }`, before any range check.
   - All sums in `bigint`. `bank(k)` = signed amount of `k` + (sum of all records − `records` of the used balance `k`), which is the sum of the
     records with a higher number. Check `bank(k)` and then `bank(k) − cleared` with `exactMoney`.
   - Do that for `n`. Within the tolerance: `equal`. Only else do it for `p`, if there is one: above the tolerance gives `mismatch`. In all
     other cases `unconfirmed`. So a value of `p` that is out of range is no fault when `n` is `equal`.
   - Return only `kind`, `day` and `difference`, the last two always of `n`.
3. One way to read the balances and the imported day: `src/reconcile/read.ts` and `src/reconcile/check.ts`. Done when `pnpm typecheck` passes
   and the `check-balances*.test.ts` files are still green.
   - Move the first two reads of `checkAccount` into an internal `readBalances(imports, accountId)` in `read.ts`: `imports.balances`, then
     `savedBalances`, then `storedImportedTo`. It gives `{ balances, importedTo }` or `storage` / `stored-invalid`, and stops at the first
     failure. `checkAccount` calls it and then reads the records as now.
4. Reading and checking for Actual: new file `src/reconcile/check-actual.ts` with `readStoredBalances` and `checkActualBalance`. Done when
   `pnpm typecheck` passes.
   - `readStoredBalances` is `async`. `balanceCheckRules` first; without rules `unknown` with its reason, and no store call. Else
     `readBalances`, and `{ kind: "read", value: { balances, importedTo, rules } }` or `{ kind: "error", code }`.
   - `checkActualBalance` returns a `stored` that is not `read` as it is. Else `bookedAmounts(pushed.records, pushed.accountId)`; null gives
     `stored-invalid`, before the comparison. Then `compareWithActual` in a `try`; a throw gives `amount-out-of-range`, without its message.
   - Build each error object from the code only.
5. The exports: `src/reconcile/index.ts`. Done when `pnpm exec vitest run src/reconcile` is green (482 tests).
   - Replace the three stubs by re-exports from `./check-actual.js` and `./compare-actual.js`. Remove the `eslint-disable` line above the stubs
     and the `import type` lines that only the stubs used. The list of exported types stays.
6. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part; then run the later parts one by one and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, fixture or SPEC.

## Files to touch
- `src/reconcile/compare.ts`: exports for use inside the module, the helper for the sign, the parameter of `exactMoney`.
- `src/reconcile/compare-actual.ts`: new, `compareWithActual`.
- `src/reconcile/read.ts`: `readBalances`.
- `src/reconcile/check.ts`: uses `readBalances`.
- `src/reconcile/check-actual.ts`: new, `readStoredBalances` and `checkActualBalance`.
- `src/reconcile/index.ts`: re-exports in place of the stubs.
- `docs/tasks/T113-reconcile-actual-comparison.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `types.ts`, `rules.ts`, `stored.ts` and `dates.ts` (they already do what is needed), both SPEC files and the module's `CLAUDE.md`
(done in the spec phase), `src/push-command` and every test file.

## Acceptance criteria
- [ ] BA1 The seven types and three functions with their signatures, and only the allowed imports: met by step 5 (and steps 2 to 4 for the
      imports), checked by `src/reconcile/balance-check.exports.test.ts`, `src/reconcile/actual-comparison.exports.test.ts` and `pnpm typecheck`.
- [ ] BA2 Rows J1 to J20, with a synthetic fixture: met by steps 2 and 5, checked by `src/reconcile/compare-with-actual.test.ts` and
      `pnpm fixtures:check`.
- [ ] BA3 A balance that fails one of the five rules has no effect; without a usable one `no-usable-balance`: met by step 2, checked by
      `src/reconcile/compare-with-actual.test.ts` and `src/reconcile/compare-with-actual.properties.test.ts`.
- [ ] BA4 The tolerance, `mismatch` against `unconfirmed`, and `day` and `difference` of the newest usable balance: met by step 2, checked by
      the same two files.
- [ ] BA5 `RangeError` for wrong input and values out of range, exact sums in any order, no value in a message, input not changed: met by
      steps 1 and 2, checked by `src/reconcile/compare-with-actual.input.test.ts`.
- [ ] BA6 `readStoredBalances`: rules first, two reads in order, never the records, fixed codes, never rejects: met by steps 3 and 4, checked by
      `src/reconcile/read-stored-balances.test.ts`.
- [ ] BA7 `checkActualBalance`: `stored` passed on, booked records only, fixed codes, never throws, no marker in a result: met by step 4, checked
      by `src/reconcile/check-actual-balance.test.ts`.

## Risks
- Money: a wrong result could say `equal` while Actual is wrong. The four rules, the sign and the tolerance test come from the code of the
  balance check and are not written a second time, and a property test ties the result to `compareBalances`.
- Steps 1 and 3 touch code of the balance check, whose rules, results and exports must not change (task file). They only move or export what
  is there; the approved tests of BC1 to BC12 are the check, so run them right after each of the two steps.
- A sum in `number`, or a range check on a partial sum, would make the order of the records decide. Only `bigint` sums, and `exactMoney` only on
  the values that the SPEC names.
- Privacy: the catch in `checkActualBalance` drops the error with its message. Nothing is logged, and no result but a comparison holds an
  amount or a day.
- In the AI sandbox only [L] (earlier hand-offs, not run for this plan): `pnpm format:check` can stop on a placeholder file, and B11 and B14 of
  `src/actual-sync` (9 tests) fail. Check the format of the changed files by name, and report what was not run. Never stage a placeholder;
  add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after each step, and `pnpm exec vitest run src/reconcile` for this module (about a second [V], measured at plan time). Until
  step 5 the 147 tests of the stubs still fail, and no other test may.
- `pnpm check:fast` after step 5.
- `pnpm check` before `/end-session`.
