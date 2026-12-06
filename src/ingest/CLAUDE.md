# src/ingest

Purpose: Scheduled fetch (at most 4 a day), raw response store, deduplication, and turning pending transactions into booked ones.
Read SPEC.md first. Public API: `src/ingest/index.ts` (nothing else is imported from outside).

## Invariants
- Every raw response is stored (encrypted, via store) before it is parsed.
- Re-running an import never creates duplicates (idempotent).
- A pending transaction becomes booked exactly once; a vanished pending item is flagged, not deleted silently.
- Fetch frequency never exceeds the configured limit; the default limit comes from facts.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts`, `src/store/index.ts`, `src/adapters/sb1/index.ts`, `src/adapters/enable-banking/index.ts`.
- Must not import: `reconcile`, `loans`, `tax`, `actual-sync`, `alerts`; never another module's internal files.
- No direct I/O: network only through adapters, disk only through store.

Test only this module: `pnpm test -- src/ingest`
