# src/adapters/enable-banking

Purpose: Reads accounts, balances and transactions through the Enable Banking PSD2 aggregator in restricted mode.
Read SPEC.md first. Public API: `src/adapters/enable-banking/index.ts` (nothing else is imported from outside).

## Invariants
- Bank-agnostic: no bank name or bank-specific branch in code; differences come from profiles (ADR 0003).
- Read-only account information; no payment initiation.
- The private key never reaches the adapter (injected `Signer`). JWTs, session ids, codes, states, account uids and response bodies are never logged or put in an error, and never leave the production machine.
- An account's name, number end and match key (T070) are personal data: returned to the caller, never logged. The full
  account number never leaves the module. `createSigner` is the only function that sees the key text.
- Stateless: fetches only when called. The per-day limit (default from fact `enable_banking.background_fetches_per_day`) is enforced by the ingest schedule, not here.
- Only GET is retried; a rate-limit answer is never retried. Requests go only to `options.baseUrl`.
- Fetch (I/O) returns raw bodies; parsing is pure and separate, so raw responses are stored before parsing.
- Public API facts (base URL, JWT claims, error codes) arrive through options; the adapter never imports `facts`.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`.
- Must not import: `facts`, `adapters/sb1`, `ingest`, `reconcile`, `loans`, `tax`, `actual-sync`, `alerts`, `store`; never another module's internal files.
- Network I/O to the aggregator only. The signing key is loaded through an injected signer; no disk access. Adapters never import each other.

Test only this module: `pnpm test -- src/adapters/enable-banking`
