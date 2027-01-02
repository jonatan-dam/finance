# src/tax

Purpose: Withholding (Skatteetaten's trekktabell logic; the published tables are fetched for tests, never committed), a yearly tax projection, and the gap in yearly tax between the interest of the tax card and the expected interest (SPEC §Tax-card gap).
Read SPEC.md first. Public API: `src/tax/index.ts` (nothing else is imported from outside).

## Invariants
- Every rate, threshold and allowance is read from `data/tax/<year>.json` or facts by id.
- Never copy Skatteetaten's trekktabell Java code (no licence file [V]); implement from published rules.
- The projection is a forecast and a check, never a source of budget money.
- Tax-card gap: above 0 means that too much is withheld. A missing amount or value gives `unknown` with a reason, never a gap of 0.
  The threshold and the decision whether it is an alert belong to `src/alerts`.
- Projection (SPEC § Projection; no code yet): every result is an estimate and says so. Above 0 means that too much is withheld, as for the gap.
  Tax and withholding are unknown separately, each with a reason; unknown is never 0. The caller passes the loan interest (to be made by `src/loan-interest`), and a loan without a share
  in the config is never counted as the user's own.
- Golden tests use synthetic or illustrative profiles only, never real income.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts`.
- Must not import: `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `loan-interest`, `tax-command`, `actual-sync`, `alerts`, `store`; never another module's internal files.
- No I/O. Rules come from facts; test tables are fetched by `pnpm golden:fetch` to `.cache/`.

Test only this module: `pnpm test -- src/tax`
