# src/store

Purpose: Encrypted SQLite store for raw responses, transactions, balances, tokens and loan entries.
Read SPEC.md first. Public API: `src/store/index.ts` (nothing else is imported from outside).

## Invariants
- Data at rest is encrypted; the key comes from the production machine, never the repo.
- No financial data in logs or error messages (ids and counts only).
- Migrations are forward-only and tested on synthetic data.
- Tests use temporary databases with synthetic data only.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`.
- Must not import: `facts`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `tax`, `actual-sync`, `alerts`; never another module's internal files.
- The only module that writes to disk (`config` and `facts` only read their own files).

Test only this module: `pnpm test -- src/store`
