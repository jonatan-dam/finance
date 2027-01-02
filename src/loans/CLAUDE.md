# src/loans

Purpose: Off-budget loan accounts: amortisation (annuity or serial, a config option), payment detection from config rules (e.g.
Read SPEC.md first. Public API: `src/loans/index.ts` (nothing else is imported from outside).

## Invariants
- Rates come from config (fixed) or facts (e.g. a published floating rate), never from code literals.
- A manual balance entry is the source of truth; the model is a forecast and a check.
- Interest + principal of a split payment equals the payment exactly, in øre; with the fee, for a payment in the bank's records.
- Detection rules come only from config; no payee account or KID in code.
- Payment detection (SPEC § Payment detection): every matcher of a loan must fit. What is not certain is reported as unclear and never
  given to a loan. The division is an estimate, is never stored and never changes an entered balance. The caller passes the records.
- Year-end check (SPEC § Year-end check, T165): every difference is app − tax return. The interest is an estimate, and every
  reason for doubt is a named gap. An unknown amount is null, never 0. The figures are never stored, and no difference is called large.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.
- Schedules are pure: interest is balance × annual rate ÷ 12 rounded once (core `multiplyDivide`), with
  the rounding mode and row cap passed in as `LoanConventions`; never a float, never a closed-form exponent.
- Entered balances (SPEC § Monthly balances): for each day the document that was added last counts, and none is changed or deleted.
  A balance that cannot be compared is named as such, never as equal. Comparisons are computed again and never stored.
- No clock: the caller passes the day.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts`, `src/store/index.ts`.
- Must not import: `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `tax`, `loan-interest`, `actual-sync`, `alerts`; never another module's internal files.
- No direct I/O; reads and writes through store.

Test only this module: `pnpm test -- src/loans`
