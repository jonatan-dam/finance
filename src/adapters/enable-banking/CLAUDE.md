# src/adapters/enable-banking

Purpose: Reads accounts, balances and transactions through the Enable Banking PSD2 aggregator in restricted mode.
Read SPEC.md first. Public API: `src/adapters/enable-banking/index.ts` (nothing else is imported from outside).

## Invariants
- Bank-agnostic: no bank name or bank-specific branch in code; differences come from profiles (ADR 0003).
- Read-only account information; no payment initiation.
- The private key and JWTs are never logged and never leave the production machine.
- At most the configured fetches per day; default from facts (`enable_banking.background_fetches_per_day`).
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`.
- Must not import: `facts`, `adapters/sb1`, `ingest`, `reconcile`, `loans`, `tax`, `actual-sync`, `alerts`, `store`; never another module's internal files.
- Network I/O to the aggregator only. The signing key is loaded through an injected signer; no disk access. Adapters never import each other.

Test only this module: `pnpm test -- src/adapters/enable-banking`
