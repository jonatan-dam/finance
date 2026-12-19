# src/actual-sync

Purpose: Pushes clean transactions to a self-hosted Actual Budget through `@actual-app/api`, using an API key scoped to one budget, and reads balances back.
Read SPEC.md first. Public API: `src/actual-sync/index.ts` (nothing else is imported from outside).

## Invariants
- Idempotent: re-pushing the same transactions never duplicates them in Actual.
- Planning is pure (SPEC §Push, ADR 0014). The run (SPEC §Connection, ADR 0015) talks to Actual only through
  the injected `ActualClient`. Only the process that the client starts loads `@actual-app/api`, and only
  the client's files touch the disk, inside the work directory (SPEC §The client, ADR 0016).
- A run always closes the client. A failed client call stops it; nothing is retried.
- The budget copy on disk is unencrypted and lives for one run only.
- Delete only directories with the app's own name pattern, only while holding the lock, and never follow a
  symbolic link. Never open an existing lock file except through `node:sqlite`.
- The app owns amount, date and cleared status. Payee is set on creation only; category and notes never.
- Entries that are reconciled, split or not the app's own are never changed or deleted.
- A transfer is never deleted and its amount never changed, because that also changes the other account.
- Never writes a balance, an opening balance or an adjustment entry.
- Record ids and `importedId`s can hold amounts and text: never in logs or error messages.
- Strings are compared in code-unit order (`<`), never with `localeCompare`.
- The API key is scoped to one budget [V] and never logged.
- Loan accounts are off-budget; transfers to them need a category [L].
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/store/index.ts`. Only `work-folder.ts`
  also imports `node:fs`, `node:path`, `node:crypto` and `node:sqlite`.
- Must not import: `facts`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `tax`, `alerts`; never another module's internal files.
- Network I/O to the Actual server only, through `@actual-app/api` (I/O boundary: ADR 0003).

Test only this module: `pnpm test -- src/actual-sync`
