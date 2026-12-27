# Plan: T089 Reconcile: balance check of stored records

Source: `src/reconcile/SPEC.md` § Balance check, § Privacy and imports, BC1 to BC12, the invariants for `compareBalances`
and the examples B1 to B18. Approved tests, frozen: the seven test files in `src/reconcile/`, `tests/helpers/reconcile.ts`
and `fixtures/reconcile/balance-examples.json`.

State at plan time [V] (local run, 2026-12-27): 177 of 183 tests in `src/reconcile` fail, all on the stubs in
`src/reconcile/index.ts`. `pnpm typecheck` passes. The types in `src/reconcile/types.ts` are complete.

## Steps (at most 7)
1. `compareBalances`: new file `src/reconcile/compare.ts`; `src/reconcile/index.ts` re-exports it in place of its stub. Done
   when the three `compare-balances*.test.ts` files pass.
   - Check first, for every balance and record: `number` is a safe integer ≥ 1, no two balances share a number, and
     `toleranceOre` is a safe integer ≥ 0. Else `RangeError` with a fixed text that names only the argument.
   - Sort copies of `balances` and `records` by number; never sort the input in place.
   - Go through the balances once, with a second index into the sorted records. Keep the running sum of the records with
     a number at or below that of the balance (`bigint`) and the latest `bookingDate` among them (rule 3).
   - Rule 4: `q` is the number of the first sorted record. Keep the earliest `bookingDate` among the records with number
     `q`; a balance with a number below `q` is not used when that date is on or before its `day`. Without records rule 4
     never applies.
   - Collect the used balances with their sum. Fewer than two: `too-few-balances`, before any range check.
   - All arithmetic on øre is in `bigint`, with `amount` negated for `owed_positive`. One small helper turns a `bigint`
     into `Money`, or throws `RangeError` with a fixed text outside the safe range. Apply it to exactly the four values
     of § Wrong input, for each used balance, the first included: `records(k)`, `amount(k) − records(k)`, drift, step.
     Not to the sum of a run of gaps, and not to a sum that belongs to no used balance.
   - Gaps (§ Gaps, steps 1 to 4): a local list with the difference and the index of the used balance that opened each
     gap. To find the run: last gap from newest to oldest, and for each one add older gaps one at a time; the first
     match is the right one (newest last gap, then shortest). Remove it with `splice`.
   - Result: exactly the keys of `BalanceComparison` and `BalanceGap`. `confirmed` is false when the newest used balance
     opened the gap. `newerNotCompared` counts all balances with a number above that of the newest used one.
2. `balanceCheckRules`: new file `src/reconcile/rules.ts`; re-export in `src/reconcile/index.ts`. Done when
   `src/reconcile/balance-check-rules.test.ts` passes.
   - Find the bank by `account.bank` in `config.banks`, then its profile in `config.profiles`. Test in the order of
     § Rules from the config: missing bank, profile, `balance_type` or `balance_check` first, then `includes_pending`.
   - Read only the fields that the SPEC names: not the account's kind, not `amount_sign`, not the `ingest` tolerance.
3. Checks of stored data: new internal files `src/reconcile/dates.ts` and `src/reconcile/stored.ts`. Done when
   `pnpm typecheck` passes; their tests run in step 4.
   - `dates.ts`: `isValidDate`, integer arithmetic as in `src/ingest/dates.ts` (year, month, day, leap years), without a
     `Date` object. Only this function; the module needs no day arithmetic.
   - `rawNumber(rawRef, accountId)`: the text starts with `raw:<accountId>:` (`startsWith`; never build a pattern from an
     id), the rest matches `/^[1-9][0-9]*$/`, and its number is a safe integer. Else null.
   - `savedBalances(rows, accountId)`: `SavedBalance[]`, or null at the first fault. Each document is an object, no array,
     with exactly the five keys of `AccountBalance`; `isMoney` from core for the amount; and no number twice. Every
     balance is checked, whatever its type. `day` comes from the row of the store, `number` from the `rawRef`.
   - `bookedAmounts(records, accountId)`: only records with status `booked`; null when one has a wrong `rawRef` (or no
     booking date, which `storedRecords` already excludes). Does not read the `rawRef` of the others.
4. `checkBalances`: new file `src/reconcile/check.ts`; `src/reconcile/index.ts` then holds only exports: remove the last stub,
   the `eslint-disable` line and the `import type` lines that only the stubs used. Done when
   `pnpm exec vitest run src/reconcile` is green (183 tests).
   - An `async` function with a plain loop over `config.accounts`, one account at a time; no `Promise.all`. Without rules:
     `unknown` with the reason, and no store call.
   - Order: `imports.balances`, `savedBalances`, `storedImportedTo`, `storedRecords`, `bookedAmounts`, `compareBalances`.
     Stop at the first failure of the account.
   - One helper makes a store call inside `try` with `await`, so a call that throws and one that rejects both give
     `storage`. An error of kind `stored-invalid` gives `stored-invalid`, every other kind `storage`.
   - A separate `try` only around `compareBalances` gives `amount-out-of-range`. A `RangeError` of the store must not
     reach it.
   - Error results are new objects with a fixed code. Never pass on an error, a message or a cause.
5. The comment of `AccountBalance.amount` in `src/core/types.ts`. Done when `git diff` shows one changed comment there and
   `pnpm typecheck` passes.
   - Take the text of `src/core/SPEC.md` § Adapter output types as it is: "Øre, with the sign as the bank delivered it. A
     debt (a used credit card) can be negative or positive; see Rules." Nothing else in the file changes.
6. Full check: no further files. Done when `pnpm check` passes, except B11 and B14 of `src/actual-sync` when it runs in the
   sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one
     (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture or SPEC.

## Files to touch
- `src/reconcile/compare.ts`: new, `compareBalances`.
- `src/reconcile/rules.ts`: new, `balanceCheckRules`.
- `src/reconcile/dates.ts`: new, internal date check.
- `src/reconcile/stored.ts`: new, internal checks of stored balances and `rawRef`.
- `src/reconcile/check.ts`: new, `checkBalances`.
- `src/reconcile/index.ts`: exports in place of the stubs.
- `src/core/types.ts`: one comment.
- `docs/tasks/T089-reconcile-balance-check.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/reconcile/types.ts`, `src/reconcile/SPEC.md` and `src/reconcile/CLAUDE.md` (done in earlier phases),
`src/ingest/`, `src/config/`, `src/store/`, and every test file.

## Acceptance criteria
- [ ] BC1 Exactly the types and three functions, and only allowed imports: met by steps 1 to 4, checked by
      `src/reconcile/balance-check.exports.test.ts` and `pnpm typecheck`.
- [ ] BC2 Examples B1 to B18: met by step 1, checked by `src/reconcile/compare-balances.test.ts` and `pnpm fixtures:check`.
- [ ] BC3 A record counts by its number: met by step 1, checked by `src/reconcile/compare-balances.test.ts`.
- [ ] BC4 A balance that is not used has no effect; `newerNotCompared`: met by step 1, checked by
      `src/reconcile/compare-balances.test.ts` and `src/reconcile/compare-balances.properties.test.ts`.
- [ ] BC5 Tolerance and solved gaps: met by step 1, checked by `src/reconcile/compare-balances.test.ts`.
- [ ] BC6 `confirmed`, `kind` and `too-few-balances`: met by step 1, checked by `src/reconcile/compare-balances.test.ts`.
- [ ] BC7 `RangeError`, input not changed, order without effect: met by step 1, checked by
      `src/reconcile/compare-balances.input.test.ts` and `src/reconcile/compare-balances.properties.test.ts`.
- [ ] BC8 The rules from the config: met by step 2, checked by `src/reconcile/balance-check-rules.test.ts`.
- [ ] BC9 One result per account in config order, three reads in order, no `commit`: met by step 4, checked by
      `src/reconcile/check-balances.test.ts`.
- [ ] BC10 Same result as `compareBalances` through a real store: met by steps 1 to 4, checked by
      `src/reconcile/check-balances.test.ts`.
- [ ] BC11 Faults and failures give the right code and end the account: met by steps 3 and 4, checked by
      `src/reconcile/check-balances.failures.test.ts`.
- [ ] BC12 Never rejects, no console, no stored text in an error: met by steps 1 and 4, checked by
      `src/reconcile/check-balances.failures.test.ts` and `src/reconcile/compare-balances.input.test.ts`.
- [ ] The comment in `src/core/types.ts`: met by step 5, checked by the code review (no test).

## Risks
- Money: a partial sum in `number` can leave the safe range and lose øre. Use `bigint` until the result; core `sum` throws on
  a partial sum [V] (`src/core/money.ts`), so do not use it here.
- `Math.min(...list)`, `Math.max(...list)` or `push(...list)` over all records throws `RangeError` for a very long list. In
  step 4 that would look like `amount-out-of-range`. Use loops.
- `compareBalances` throws only `RangeError` for the checked data that step 4 gives it. The `catch` there does not rethrow
  another error, because `checkBalances` must never reject; a comment says so. [U]
- The plain search for a run takes cubic time in the number of open gaps. A sketch of the worst case, with a new gap at every
  balance, took about 40 ms for 365 balances, 0.7 s for 1000 and 5 s for 2000 [V] (local run, 2026-12-27). That needs a
  wrong setting for years, and `balance_check_from` then starts again. Accepted: no faster search in this task. [U]
- Security: a message or result that holds stored text. Fixed codes and fixed messages only; BC12 checks this with markers.
- A third module gets its own date check, next to `src/ingest` and `src/actual-sync`. The SPEC and the import rules ask for an
  internal helper; moving it to `src/core` is a later task ("Dates" is TBD in `src/core/SPEC.md`).
- The SPEC names no check of the `day` of a stored balance. Do not add one: the store checks the day when it saves [V]
  (`src/store/import-changes.ts`), and nothing in the SPEC gives a code for it.

## Open questions
None

## Check commands
- `pnpm exec vitest run src/reconcile` after steps 1 to 4 (under a second on the stubs [V]); until step 4 is done, the tests of
  the remaining stubs still fail.
- `pnpm check:fast` after steps 4 and 5. After step 5 it can run most of the tests, because many files import core.
- `pnpm check` before `/end-session`.
