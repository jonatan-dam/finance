# Plan: T092 Reconcile: match transfers between stored records

Source: `src/reconcile/SPEC.md` § Transfer matching, § Privacy and imports, TM1 to TM12, the invariants for `matchTransfers`
and the examples T1 to T22. Approved tests, frozen: the seven test files that the task file lists,
`tests/helpers/transfers.ts` and `fixtures/reconcile/transfer-examples.json`.

State at plan time [V] (local run, 2026-12-27): 146 tests in `src/reconcile` fail, all in the five `match-transfers*` and
`find-transfers*` files and all on the two stubs in `src/reconcile/index.ts`. `pnpm typecheck` passes. The types in
`src/reconcile/types.ts` are complete.

## Steps (at most 7)
1. Day numbers: `src/reconcile/dates.ts`. Done when `pnpm typecheck` passes; the tests of step 2 check the result.
   - Add `dayNumber(date)`: days since 1970-01-01 of a valid date, with the integer arithmetic of `dayNumber` in
     `src/ingest/dates.ts`. No `Date` object. Do not import it: another module's internal file is forbidden.
   - `isValidDate` keeps its behaviour. Update the comment at the top of the file, which says that it only checks dates.
   - Copy nothing else from there (`dateFromDayNumber` is not needed).
2. `matchTransfers`: new file `src/reconcile/match.ts`; `src/reconcile/index.ts` re-exports it in place of its stub. Done when
   the three `match-transfers*.test.ts` files pass.
   - Check first, also for an empty list and for records with amount 0: `maxDays` is a safe integer ≥ 0, every `bookingDate`
     is valid, and no two records have the same `accountId` and `id` (a `Map` from account to a `Set` of ids, not a joined
     text). Else `RangeError` with a fixed text that names only the argument, without a value and without a `cause`.
   - Leave out amounts of 0. Put the others in classes by `Math.abs(amount)`, each with a list of money out and one of money
     in, and with the day number of each record. Amounts are only compared, never added.
   - In each class, find the joins: every record with money out and every one with money in, of different accounts and at most
     `maxDays` days apart. Keep them in a `Map` from distance to joins.
   - Go through the distances that occur, in ascending order. Never loop from 0 to `maxDays`: it can be 2^53 − 1.
   - At each distance, first keep only the joins of which both records are still free. Then collect the groups (records joined
     directly or through others) with a loop and a work list, not with recursion. Mark every record of a group as used,
     paired or ambiguous.
   - A group is paired when both sides have the same number of records and each side has one account and one booking date. Sort
     copies of both sides by `id` and pair by index. Every other group is ambiguous, as a whole.
   - Order: one helper compares two texts with `<`, never with `localeCompare`; one compares records by `bookingDate`,
     `accountId`, `id`. Sort each group, then the groups by their first record, and the pairs by `from`.
   - Sort only new arrays. The result holds the records of the input themselves.
3. Shared read helper: new internal file `src/reconcile/read.ts`; `src/reconcile/check.ts` imports it. Done when the
   `check-balances*.test.ts` files still pass, unchanged.
   - Move `read` out of `check.ts` as it is, with its comment. Its error type becomes `"storage" | "stored-invalid"`, the two
     codes that it can give; the wider `ErrorCode` of `check.ts` accepts them. Nothing else in `check.ts` changes.
4. `findTransfers`: new file `src/reconcile/transfers.ts`; `src/reconcile/index.ts` then holds only exports: remove the last
   stub, the `eslint-disable` line and the `import type` lines that only the stubs used. Done when
   `pnpm exec vitest run src/reconcile` is green.
   - An `async` function. Without `config.reconcile`: `not-configured`, before any store call.
   - A plain loop over `config.accounts`, one at a time; no `Promise.all`. Read with `read(() => storedRecords(...))`. At the
     first failure return `error` with the account's id from the config and the code; read no further account.
   - The same `id` twice in one account, over all its records whatever their status, gives `stored-invalid`. Check this before
     the records that are not booked are left out.
   - Of each `booked` record make a new object with exactly `accountId`, `id`, `bookingDate` and `amount`; never a spread of
     the stored record. A booked record without a booking date gives `stored-invalid`, which also narrows the type
     (`storedRecords` already refuses it).
   - Call `matchTransfers` once, after the loop, with the records of all accounts and `transfer_match_days`. Without accounts
     this gives two empty lists.
5. Full check: no further files. Done when `pnpm check` passes, except B11 and B14 of `src/actual-sync` when it runs in the
   sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one
     (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture or SPEC.

## Files to touch
- `src/reconcile/dates.ts`: `dayNumber` and the comment at the top.
- `src/reconcile/match.ts`: new, `matchTransfers`.
- `src/reconcile/read.ts`: new, the read helper that `check.ts` has today.
- `src/reconcile/check.ts`: imports that helper; no change in behaviour.
- `src/reconcile/transfers.ts`: new, `findTransfers`.
- `src/reconcile/index.ts`: exports in place of the stubs.
- `docs/tasks/T092-reconcile-transfer-matching.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/reconcile/types.ts`, `src/reconcile/SPEC.md` and `src/reconcile/CLAUDE.md` (done in earlier phases),
`src/ingest/`, `src/config/`, `src/store/`, and every test file.

## Acceptance criteria
- [ ] TM1 Exactly the types and two functions, beside those of BC1: met by steps 2 and 4, checked by
      `src/reconcile/transfer-matching.exports.test.ts`, `src/reconcile/balance-check.exports.test.ts` and `pnpm typecheck`.
- [ ] TM2 Examples T1 to T22: met by step 2, checked by `src/reconcile/match-transfers.test.ts` and `pnpm fixtures:check`.
- [ ] TM3 Two records alone are paired exactly when they are candidates: met by steps 1 and 2, checked by
      `src/reconcile/match-transfers.test.ts`.
- [ ] TM4 The nearer partner is paired: met by step 2, checked by `src/reconcile/match-transfers.test.ts` and
      `src/reconcile/match-transfers.properties.test.ts`.
- [ ] TM5 A group that is not paired is ambiguous as a whole: met by step 2, checked by
      `src/reconcile/match-transfers.test.ts`.
- [ ] TM6 Equal records on both sides: met by step 2, checked by `src/reconcile/match-transfers.test.ts`.
- [ ] TM7 Order of the result, input not changed, empty input: met by step 2, checked by
      `src/reconcile/match-transfers.test.ts` and `src/reconcile/match-transfers.properties.test.ts`.
- [ ] TM8 `RangeError` for wrong input, and a `maxDays` of 2^53 − 1 at once: met by steps 1 and 2, checked by
      `src/reconcile/match-transfers.input.test.ts`.
- [ ] TM9 `not-configured`, or each account once in config order, and no `commit`: met by step 4, checked by
      `src/reconcile/find-transfers.test.ts`.
- [ ] TM10 Records that have no effect: met by step 4, checked by `src/reconcile/find-transfers.test.ts`.
- [ ] TM11 The first account that cannot be read ends the search: met by steps 3 and 4, checked by
      `src/reconcile/find-transfers.failures.test.ts`.
- [ ] TM12 Never rejects, no console, no stored text in a result: met by steps 3 and 4, checked by
      `src/reconcile/find-transfers.failures.test.ts` and `src/reconcile/find-transfers.test.ts`.

## Risks
- Money: a pair made from a tie would be a guess. Drop the joins of used records before the groups of a distance are formed,
  and mark records only when a whole group is known. The examples T10 to T16 and the property tests check this.
- A loop over every distance would hang with a `maxDays` of 2^53 − 1, and a test runner cannot stop it (task file, Decisions
  [L]). Step 2 goes only through distances that occur. If a test run hangs, look there first.
- Many records with the same amount: finding the joins compares every one with money out with every one with money in, so the
  time grows with the square of their number. Only joins within `maxDays` are kept, and the config allows at most 31 days [V]
  (`src/config/schema.ts`). Accepted without a faster search; not measured [U].
- `push(...list)` with a very long list throws `RangeError`, and recursion over a long chain of joins can too. In step 4 that
  would make `findTransfers` reject. Use loops.
- `findTransfers` has no `try` around `matchTransfers`: the SPEC says that it does not throw after the checks, and gives no code
  for it. That rests on a config that `src/config` has loaded, with valid days and no account id twice [V]
  (`src/config/schema.ts`, `src/config/rules.ts`). [U] for a config built in another way.
- Step 3 changes a file of the balance check. It only moves the helper, so that both functions treat a failing store in the
  same way; the approved tests of T089 must pass unchanged.
- `src/reconcile` gets its own copy of `dayNumber`. The SPEC asks for an internal helper; moving dates to `src/core` is a later
  task.

## Open questions
None

## Check commands
- `pnpm exec vitest run src/reconcile` after steps 2 to 4; until step 4 is done, the `find-transfers*` tests still fail.
- `pnpm check:fast` after steps 3 and 4.
- `pnpm check` before `/end-session`.
