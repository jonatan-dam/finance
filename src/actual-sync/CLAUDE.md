# src/actual-sync

Purpose: Pushes clean transactions and balances to a self-hosted Actual Budget through `@actual-app/api`, using an API key scoped to one budget.
Read SPEC.md first. Public API: `src/actual-sync/index.ts` (nothing else is imported from outside).

## Invariants
- Idempotent: re-pushing the same transactions never duplicates them in Actual.
- The API key is scoped to one budget [V] and never logged.
- Loan accounts are off-budget; transfers to them need a category [L].
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/store/index.ts`.
- Must not import: `facts`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `tax`, `alerts`; never another module's internal files.
- Network I/O to the Actual server only, through `@actual-app/api` (I/O boundary: ADR 0003).

Test only this module: `pnpm test -- src/actual-sync`
