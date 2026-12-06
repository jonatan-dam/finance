# src/adapters/sb1

Purpose: Reads accounts, balances and transactions through SpareBank 1's Personlig klient API.
Read SPEC.md first. Public API: `src/adapters/sb1/index.ts` (nothing else is imported from outside).

## Invariants
- Read-only: never calls a transfer or payment endpoint, even though one is documented [V].
- Never sees BankID credentials; the browser login is done by the human.
- Tokens are never logged; responses are returned raw plus normalised.
- Output uses the shared adapter types from `core`; no SB1-specific type leaks out.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`.
- Must not import: `facts`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `tax`, `actual-sync`, `alerts`, `store`; never another module's internal files.
- Network I/O to the bank API only. Tokens are handed in and out through an injected interface; no disk access. Adapters never import each other.

Test only this module: `pnpm test -- src/adapters/sb1`
