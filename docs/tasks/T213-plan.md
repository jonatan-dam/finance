# Plan: T213 Loan interest: read the accounts and balances of the loans

Source: `src/loan-interest/SPEC.md` § Reading (`readLoanInterestData`), YR1 to YR6, R1 and R2. The new code is one small file,
`src/loan-interest/read.ts`, and a re-export in place of the stub. No dependency, config option, fact or stored data is added.

Approved tests, frozen: the three `*.test.ts` in `src/loan-interest` and everything in `tests/helpers`.

State at plan time [V] (local run, 2027-01-02): `pnpm typecheck`, `pnpm lint` and `pnpm format:check` pass. In `src/loan-interest` 60 of 67
tests fail, all because of the stub.

What the code builds on [V] (read there):
- `storedImportedTo` and `storedRecords` of `src/ingest` make one store call each and pass on its error. They are `async`, so a call that throws
  becomes a rejection.
- `readLoanBalances` of `src/loans` is not `async` and makes no store call: `loanBalances.list` comes first.
- `src/planner-baseline/read.ts` reads the same things in the same way, but ends at the first failure. It is the model for the style; it is
  internal to that module, so nothing is imported from it.

## Steps (at most 7)
1. The function: new `src/loan-interest/read.ts`. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 2.
   - A header comment like those of the other files: the SPEC section, the task, only reads, never passes on an error, message or cause.
   - A helper `read(call)` that awaits `call()` inside `try`. It gives the value, or a new failure that holds only a `LoanInterestReadError`:
     `stored-invalid` when the returned error has that kind, `storage` for every other error and for anything thrown or rejected. `catch` binds
     nothing, so a rejected object that looks like an error is never looked at.
   - A helper for one account: `storedImportedTo`; when it fails, `not-read`; when it is null, `read` with `records: []` and no second call;
     else `storedRecords`, then `read` or `not-read`. The comment says why the day comes before the records.
   - A helper for one loan: `loanBalances.list(loan.id)`, then `readLoanBalances(loan, …)` on its value, both inside one `read` call.
   - `export async function readLoanInterestData(store, loans)` with the doc comment and the signature of the SPEC. The accounts are
     `new Set(loans.map(({ detection }) => detection.from_account))`, which keeps the order of first naming (a plain object would not, for
     ids such as `"20"`). Two `for…of` loops with `await`, accounts first; no `Promise.all`.
   - Records and balances are passed on as they are: no copy, filter or sort. Each `not-read` element is built with its three keys only.
   - Imports: functions only from `../ingest/index.js` and `../loans/index.js`; everything else, also from core, config and store, with
     `import type`.
2. Export: `src/loan-interest/index.ts`. Done when `pnpm test src/loan-interest` is green (67 tests).
   - Replace the stub by `export { readLoanInterestData } from "./read.js";`.
   - Remove the three type imports that only the stub used. Keep the header comment and the export of the four types.
   - Commit steps 1 and 2.
3. All checks: no new files, only fixes in the two files above. Done when every part of `pnpm check` passes, except B11 and B14 of
   `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md` § Known limits).
   - Run the parts as § Check commands says, and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, SPEC or other source file.

## Files to touch
- `src/loan-interest/read.ts`: new, `readLoanInterestData` and its internal helpers.
- `src/loan-interest/index.ts`: the re-export instead of the stub and its imports.
- `docs/tasks/T213-loan-interest-reading.md` (Progress) and `docs/STATUS.md`: at `/end-session`.

Not touched: `types.ts`, `SPEC.md` and `CLAUDE.md` of the module, every other module, `data/`, `package.json`, and every test and helper.

## Acceptance criteria
- [ ] YR1 The function and the four types are exported and nothing else, only allowed imports, no clock, randomness, process or console: met
      by steps 1 and 2, checked by `src/loan-interest/loan-interest.exports.test.ts` with `pnpm typecheck` (the types and the signature)
- [ ] YR2 The store calls of R1, in order, one at a time, each account once, none without a loan: met by steps 1 and 2, checked by
      `src/loan-interest/loan-interest.reading.test.ts`
- [ ] YR3 The values are those of the three functions; without an imported day `records` is `[]` and is not read; no entries give `[]`: met by
      steps 1 and 2, checked by `src/loan-interest/loan-interest.reading.test.ts`
- [ ] YR4 An error, a throw or a rejection gives `storage` for that account or loan only, later reads are made, and the promise never
      rejects: met by steps 1 and 2, checked by `src/loan-interest/loan-interest.reading.test.ts` and
      `src/loan-interest/loan-interest.reading-store.test.ts`
- [ ] YR5 A document that is not valid gives `stored-invalid` for its account or loan only (R2), exactly three keys and no marker: met by
      steps 1 and 2, checked by `src/loan-interest/loan-interest.reading.test.ts` and `src/loan-interest/loan-interest.reading-store.test.ts`
- [ ] YR6 An import between any two store calls: every record of the import that saved the day is there: met by step 1 (the day before the
      records) and step 2, checked by `src/loan-interest/loan-interest.reading-store.test.ts`

## Risks
- Money: a payment that is not read would make the interest of a year too low. Mitigation: the day is read before the records, nothing is
  filtered, and a failed read is `not-read`, never an empty list.
- Privacy: an error of the store can hold a text. Mitigation: only the kind is compared and nothing of the error is passed on; YR5 looks for
  markers, also in hidden keys.
- The helper `read` looks like the one in `src/planner-baseline`. Accepted: that one is internal and has another error type, and sharing it
  would change a module outside this task. [U]
- The source check of `loan-interest.exports.test.ts` also reads the new file. The word `Date` by itself, `process` and `console` are refused
  in code and allowed in comments; `IsoDate` is allowed [V] (read in the test).
- `pnpm test -- <path>` ran the whole suite in an earlier task [V] (plan of T208), and the module's `CLAUDE.md` uses that form. Mitigation:
  `pnpm test src/loan-interest`, without `--`.

## Open questions
None

## Check commands
Commands in one group do not depend on each other: start them at the same time, as separate calls. The groups run one after the other.
- After step 1: `pnpm typecheck` and `pnpm lint`. `pnpm check:fast` cannot pass before step 2.
- After step 2: `pnpm check:fast`, then `pnpm lint` and `pnpm format:check`.
- Step 3, before `/end-session`, every part of `pnpm check`:
  1. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check`;
  2. `pnpm test` by itself, because it already uses several workers and some tests have a time limit;
  3. `pnpm test:tools` and `pnpm test:golden`.
