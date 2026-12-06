# src/tax

Purpose: Withholding (Skatteetaten's trekktabell logic; the published tables are fetched for tests, never committed), a yearly tax projection, and the tax-card interest gap alert (threshold from config).
Read SPEC.md first. Public API: `src/tax/index.ts` (nothing else is imported from outside).

## Invariants
- Every rate, threshold and allowance is read from `data/tax/<year>.json` or facts by id.
- Never copy Skatteetaten's trekktabell Java code (no licence file [V]); implement from published rules.
- The projection is a forecast and a check, never a source of budget money.
- Golden tests use synthetic or illustrative profiles only, never real income.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts`.
- Must not import: `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `actual-sync`, `alerts`, `store`; never another module's internal files.
- No I/O. Rules come from facts; test tables are fetched by `pnpm golden:fetch` to `.cache/`.

Test only this module: `pnpm test -- src/tax`
