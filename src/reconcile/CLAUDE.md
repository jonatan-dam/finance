# src/reconcile

Purpose: Daily balance checks (computed balance against the bank's balance) and matching transfers between the user's own accounts.
Read SPEC.md first. Public API: `src/reconcile/index.ts` (nothing else is imported from outside).

## Invariants
- A mismatch is reported with the difference in øre; it is never auto-corrected.
- The balance check compares changes between saved balances, never the sum of all records (SPEC §Balance check, T085).
- A record counts for a balance by the number in its `rawRef`, never by its booking date. Only booked records count.
- What cannot be compared is `unknown`, never `equal`. Nothing is guessed from a bank, a balance type or a kind of account.
- No branch on a bank, an adapter or a route: the profile alone says how to read a balance. A default that an adapter fills in for the
  import does not count here (SPEC §Balance check on the SB1 route, T187; no code).
- `compareBalances` is pure: no clock, no store. `checkBalances` only reads: it never calls `commit`.
- Its sums are exact, and only a named value outside the safe range throws, so the order of the records never decides (SPEC
  §Wrong input). Core `sum` throws on a partial sum.
- It reads the balances first, then the imported day, then the records, so an import at the same time does no harm.
- Results are financial data: no log, and no amount, date, id or text from a bank or an exception in an error.
- A transfer is matched only between accounts listed in the instance config.
- Matching is deterministic: same input, same pairs.
- Transfers are matched by account, booking date and exact amount only (SPEC §Transfer matching, T086); never by text or
  account number. Only booked records count.
- The nearest date wins. A tie is reported as ambiguous and never paired by guess.
- One account that cannot be read ends the search for transfers: no pairs from incomplete data. Pairs are never stored.
- `matchTransfers` is pure, and `findTransfers` only reads.
- The comparison with Actual (SPEC §Balance in Actual, T113) has its rules in `src/push-command/SPEC.md` §Balance in Actual, and only
  there. Actual's balance comes in as an amount.
- `compareWithActual` and `checkActualBalance` are pure. `readStoredBalances` only reads, and never the records.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/store/index.ts`, `src/ingest/index.ts` (only `storedRecords`,
  `storedImportedTo` and types).
- Must not import: `facts`, `adapters/sb1`, `adapters/enable-banking`, `loans`, `tax`, `actual-sync`, `alerts`; never another module's internal files.
- No package and no `node:` built-in. No direct I/O; reads through store.

Test only this module: `pnpm test -- src/reconcile`
