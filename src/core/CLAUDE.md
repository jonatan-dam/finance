# src/core

Purpose: Shared value types: Money (integer øre), calendar dates without time zones, the normalised adapter output types (`FetchedTransaction`, `FetchBatch`, `AccountBalance`, `IsoDate`; T023), and Result types for expected failures.
Read SPEC.md first. Public API: `src/core/index.ts` (nothing else is imported from outside).

## Invariants
- Money is an integer number of øre: a branded safe-integer `number`; rate arithmetic uses `bigint` internally (ADR 0002, T001).
- Every rounding call names its mode; there is no default rounding mode.
- Arithmetic never silently loses øre: rounding is explicit and named at the call site.
- Dates are plain calendar dates (YYYY-MM-DD) unless a timestamp is really needed.
- Pure functions only; no dependency on any other module.
- The adapter output types are declared only here; other modules re-export them and never redeclare them (SPEC §Adapter output types).
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: nothing from other modules.
- Must not import: `config`, `facts`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `tax`, `actual-sync`, `alerts`, `store`; never another module's internal files.
- No I/O of any kind.

Test only this module: `pnpm test -- src/core`
