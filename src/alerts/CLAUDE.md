# src/alerts

Purpose: Alerts for consent expiry, balance mismatch and tax-card interest gap.
Read SPEC.md first. Public API: `src/alerts/index.ts` (nothing else is imported from outside).

## Invariants
- Alert text carries no balances, amounts or account details; it names the condition and where to look.
- Thresholds (warning days, tax-card gap) come from config.
- Each alert is sent once per condition and period, not on every run.
- Pure functions decide which alerts are due: no store, config, clock or network, and `now` is an argument (SPEC §Alert conditions).
- A message holds only the fixed texts of the SPEC and a warning day: never a bank or account id, a date or a code. A key is never
  sent, printed or logged.
- The key of the tax-card gap holds the two interest amounts. An `unknown` gap is no alert, but never treat it as no gap.
- The form of a key is stored data: changing it needs a plan for the keys that are already stored.
- An alert counts as sent only after the sending part has said `sent` and the keys have been saved. Twice is better than never.
- Days left are calendar days in the configured time zone, never a number of hours.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/store/index.ts`, `src/reconcile/index.ts` (only types),
  `src/tax/index.ts` (only types, for SPEC §Tax-card gap).
  The files of SPEC §Alert conditions import only the types of `reconcile`; those of §Tax-card gap only `core` and the types of `tax`.
- Must not import: `facts`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `loans`, `actual-sync`; never another module's internal files.
- `reconcile` and `tax` never import this module. The command that reads config, secrets, consents and store and calls this module is
  `src/alert-command` (not built yet; SPEC §What runs the alerts).
- Network I/O to the configured alert channel only (I/O boundary: ADR 0003).

Test only this module: `pnpm test -- src/alerts`
