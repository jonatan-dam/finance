# src/alerts

Purpose: Alerts for consent expiry, balance mismatch and tax-card interest gap.
Read SPEC.md first. Public API: `src/alerts/index.ts` (nothing else is imported from outside).

## Invariants
- Alert text carries no balances, amounts or account details; it names the condition and where to look.
- Thresholds (warning days, tax-card gap) come from config.
- Each alert is sent once per condition and period, not on every run.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/store/index.ts`.
- Must not import: `facts`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `tax`, `actual-sync`; never another module's internal files.
- Network I/O to the configured alert channel only (I/O boundary: ADR 0003).

Test only this module: `pnpm test -- src/alerts`
