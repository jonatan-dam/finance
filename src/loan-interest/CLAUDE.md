# src/loan-interest

Purpose: Gives the tax projection the interest on each configured loan in one income year: what was paid by the stored records, and a forecast for the rest.
Read SPEC.md first. Public API: `src/loan-interest/index.ts` (nothing else is imported from outside). Specified by T210; no code yet.

## Invariants
- Every amount is an estimate, for the whole loan. `ownShare` is only passed on; the projection applies it.
- Interest is never 0 because something is missing: the loan is then `unknown`, with every reason that was found.
- Each planned payment day of the year counts once, in `paid` or in `ahead`. A day whose payment can no longer come makes the loan unknown.
- Records after the imported day or after `today`, and balances after `today`, are never used.
- The forecast starts from the newest entered balance before the first payment day that it counts. Never use `principal_ore`.
- Payments, divisions, gaps, missing days, payment days and schedules come from `src/loans`; never copy their rules here. Payments are looked for with all loans whose account was read.
- `readLoanInterestData` is the only function that reads the store. It never writes and never rejects, and reads one thing at a time, the imported day before the records. A failure affects only its own account or loan.
- `loanInterestOfYear` is pure: no clock, no store; the caller passes the data, the facts, the year and the day.
- Labels are passed on, never upgraded.
- The type `LoanYearInterest` is that of `src/tax`. `src/loans` exports another one with the same name, for the year-end check: never import that here.
- Nothing is stored and nothing is logged. No result or error holds a record id, an account, a text from a bank or a detection rule.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`; and, besides types, only these functions:
  - `src/ingest/index.ts`: `storedImportedTo` and `storedRecords`;
  - `src/loans/index.ts`: `readLoanBalances`, `findLoanPayments`, `divideLoanPayments`, `missingLoanPayments`, `checkLoanYear`, `loanScheduleFromConfig` and `loanPaymentDays`.
- Only types from `src/config/index.ts`, `src/facts/index.ts`, `src/store/index.ts` and `src/tax/index.ts`. Tests may also call these four.
- Must not import: `adapters/sb1`, `adapters/enable-banking`, `reconcile`, `planner`, `planner-baseline`, `actual-sync`, `alerts`; never another module's internal files.
- No package and no `node:` built-in. No I/O but the store that `readLoanInterestData` is given.
- `src/tax` and `src/loans` must not import this module. Its caller is the command that shows the tax projection (T211).

Test only this module: `pnpm test -- src/loan-interest`
