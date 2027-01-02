# src/loan-interest

Purpose: Gives the tax projection the interest on each configured loan in one income year: what was paid by the stored records, and a forecast for the rest.
Read SPEC.md first. Public API: `src/loan-interest/index.ts` (nothing else is imported from outside).
The reading (`readLoanInterestData`, YR1 to YR6) is specified by T210 and built by T213. The interest itself (`loanInterestOfYear`) is a draft in the SPEC without criteria: build nothing from it before its follow-up spec task is done.

## Invariants
- `readLoanInterestData` is the only function that reads the store. It never writes and never rejects, and reads one thing at a time, the imported day before the records. A failure affects only its own account or loan.
- Payments, divisions, gaps, missing days, payment days and schedules come from `src/loans`; never copy their rules here.
- Interest is never 0 because something is missing: the loan is then unknown, with a reason. Every amount is an estimate, for the whole loan.
- Nothing is stored and nothing is logged. No error holds a record id, an account, a text from a bank or a detection rule.
- The type `LoanYearInterest` is that of `src/tax`. `src/loans` exports another one with the same name, for the year-end check: never import that here.
- No clock: the caller passes the day.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`; and, besides types, only these functions:
  - `src/ingest/index.ts`: `storedImportedTo` and `storedRecords`;
  - `src/loans/index.ts`: `readLoanBalances`. The follow-up spec task adds what the interest itself needs (the draft names the functions).
- Only types from `src/config/index.ts` and `src/store/index.ts`. Tests may also call these two.
- Must not import: `adapters/sb1`, `adapters/enable-banking`, `reconcile`, `planner`, `planner-baseline`, `actual-sync`, `alerts`; never another module's internal files.
- No package and no `node:` built-in. No I/O but the store that `readLoanInterestData` is given.
- `src/tax` and `src/loans` must not import this module. Its caller is `src/tax-command` (specified by T211).

Test only this module: `pnpm test -- src/loan-interest`
