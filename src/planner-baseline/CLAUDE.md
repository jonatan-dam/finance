# src/planner-baseline

Purpose: Builds the planner's baseline from the stored records, the entered loan balances, the rules in the config and what was entered by hand, and says where each number comes from.
Read SPEC.md first. Public API: `src/planner-baseline/index.ts` (nothing else is imported from outside).

## Invariants
- The budget never looks better than the data: a doubtful expense counts as spending, and doubtful money in is no income.
- Every counted record is in exactly one place. Spending without a rule is the category `unsorted`, never dropped.
- `buildBaseline` and `baselineDebts` are pure: no clock, no store; the caller passes the day. `readBaselineData` only reads: it never calls a store function that writes.
- The first read that fails ends the whole read. No result is built from a part of the data.
- Rules come only from the config. No name of a payee, shop, bank or employer in code, SPEC or fixtures.
- A loan without an entered balance, a rate or a schedule is reported as absent, and its payments then count as spending. A balance is never made up.
- An item entered by hand counts before the stored one with the same id, and the result says so.
- Only booked records of on-budget accounts in whole months count. No month is made up or padded.
- A card's balance is shown and never put in the plan.
- Transfers come from `reconcile`, payments, balances and rates from `loans`; never copy their rules here (only the comparison of texts has a helper of its own; SPEC § How a rule compares). Labels are passed on, never upgraded.
- Nothing is stored and nothing is logged. No result or error holds a record id, a text from a bank or a value of a rule.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/ingest/index.ts` (only `storedRecords`, `storedImportedTo` and types), `src/reconcile/index.ts`, `src/loans/index.ts`;
  only types from `src/facts/index.ts`, `src/store/index.ts` and `src/planner/index.ts`. Tests may also call those three.
- Must not import: `planner-web`, `adapters/sb1`, `adapters/enable-banking`, `tax`, `actual-sync`, `alerts`; never another module's internal files.
- No package and no `node:` built-in. No direct I/O; reads through store.

Test only this module: `pnpm test -- src/planner-baseline`
