# src/store

Purpose: Encrypted SQLite store for raw responses, transactions, balances, tokens, loan entries and investment entries.
Read SPEC.md first. Public API: `src/store/index.ts` (nothing else is imported from outside).

## Invariants
- Data at rest is encrypted; the key comes from the production machine, never the repo.
  Exception: the public withholding-table zip is stored as fetched and verified by pinned SHA-256
  on every load (T009; SPEC § Withholding tables).
- Scenario documents are sealed one by one (AES-256-GCM, `node:crypto`) on `node:sqlite`; the key
  is passed in and never written anywhere (T015; SPEC § Encryption, ADR 0011).
- Pushed lists (T061; SPEC § Pushed lists) are sealed like scenarios, one row per account; a list saved
  for another Actual account reads as empty.
- Import data (T064, T065; SPEC § Import data, ADR 0019) share one revision per account; one `commit` writes all
  changes or none. A record id is financial data: it is stored only sealed and as a keyed hash.
- Consent documents (T070; SPEC § Consents, ADR 0020) hold session ids: one sealed document per bank, and only the bank id
  and the revision are plain text. No call removes a row, so an old revision is never valid again.
- The keys of sent alerts (T109; SPEC § Sent alerts) are one sealed list in one row; only its revision is plain text. A list that
  cannot be read is an error: never read as empty, and never replaced by `save`.
- Entered loan balances (T128; SPEC § Loan balances) are only added, never changed or removed: one sealed document per entry, and only the loan id
  and the number are plain text. An entry that is missing or cannot be read is an error for the whole list, because it could be the one that counts.
- Investment entries (T137; SPEC § Investment entries, ADR 0023) follow the same rules, in one series for all funds: only the number is plain text. One `add`
  stores all its documents next to each other, or none.
- Migrations other than 1 run after the key check, so a wrong key never changes the file.
- The baseline file is read only: never created, written or followed through a symlink (T015). Opening it never waits,
  also not for a named pipe (T076).
- The access-link file replaces or deletes only a file that holds an access link; neither the link nor
  the path appears in an error (T032; SPEC § Access link file).
- A backup (T115; SPEC § Backup, ADR 0022) is a copy of the whole store, sealed with a backup key that is not the store key. Writing one never
  changes, creates or migrates the store, never replaces a file and never creates the directory. The store file is opened through SQLite only.
- A restore (T116; SPEC § Restore) makes a store only where nothing exists: it checks the whole backup in memory first, never replaces, moves or
  deletes a store or a journal, never creates the directory, and never changes the backup.
- Withholding tables are never committed; they live only in the instance's private directory.
- No financial data in logs or error messages (ids and counts only).
- Migrations are forward-only and tested on synthetic data.
- Tests use temporary databases with synthetic data only.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`.
- Must not import: `facts`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `investments`, `tax`, `actual-sync`, `alerts`, `planner`, `planner-web` (port types are structural copies); never another module's internal files.
- The only module that writes to disk (`config` and `facts` only read their own files).
- Network: only `fetchWithholdingTables`, and only through the injected `options.fetch`; never the
  global `fetch`, `http`, `https` or `net`.

Test only this module: `pnpm test -- src/store`
