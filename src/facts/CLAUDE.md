# src/facts

Purpose: Loads `data/facts.json` and `data/tax/<year>.json`, validates them with a zod schema in `src/facts/schema.ts`, offers lookup by fact id, and lists facts that are due for a re-check (`pnpm facts:due`).
Read SPEC.md first. Public API: `src/facts/index.ts` (nothing else is imported from outside).

## Invariants
- Every fact has: id, value, unit, applies_from, applies_to, status, label, source{title,url,publisher,published}, checked_on, next_check, trigger, notes.
- Values are strings in data/ and are parsed by unit; money and rates never become floats.
- Lookup by an unknown id is an error, never a default value.
- Labels are read as stored; code never upgrades a label.
- `pinnedTables` (SPEC § Pinned tables; not built yet, T159) is the only reader of the facts `tax.text_tables.<year>.*`. `src/store` checks the values.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`.
- Must not import: `config`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `tax`, `actual-sync`, `alerts`, `store`; never another module's internal files.
- Disk: reads files under `data/` only (read-only). Only `store` writes to disk.

Test only this module: `pnpm test -- src/facts`
