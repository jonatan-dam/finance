# src/config

Purpose: Instance-config schema (zod) and loader.
Read SPEC.md first. Public API: `src/config/index.ts` (nothing else is imported from outside).

## Invariants
- No owner-specific value is ever committed; the repo holds only `config/example.json`.
- The loader validates with zod and fails closed with a clear message; no partial config.
- Secrets are referenced (e.g. environment variable names or file paths), never stored inline.
- `alerts.mail_server` (SPEC § Alert mail server, ADR 0025): never add a field that allows an unencrypted connection, an unchecked certificate or
  a sending without a login. Its `password_ref` names a secret that no other field names, because that secret is sent to the server.
- Money amounts in config are integer øre; rates are decimal strings.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`.
- Must not import: `facts`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `tax`, `actual-sync`, `alerts`, `store`; never another module's internal files.
- Disk: reads the instance-config file only (read-only). Only `store` writes to disk.

Test only this module: `pnpm test -- src/config`
