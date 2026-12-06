# src/reconcile

Purpose: Daily balance checks (computed balance against the bank's balance) and matching transfers between the user's own accounts.
Read SPEC.md first. Public API: `src/reconcile/index.ts` (nothing else is imported from outside).

## Invariants
- A mismatch is reported with the difference in øre; it is never auto-corrected.
- A transfer is matched only between accounts listed in the instance config.
- Matching is deterministic: same input, same pairs.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/store/index.ts`.
- Must not import: `facts`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `loans`, `tax`, `actual-sync`, `alerts`; never another module's internal files.
- No direct I/O; reads and writes through store.

Test only this module: `pnpm test -- src/reconcile`
