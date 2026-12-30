# src/planner-baseline

Purpose: Builds the planner's baseline from the stored records, the entered loan balances, the rules in the config and what was entered by hand, and says where each number comes from.
Read SPEC.md first. Public API: `src/planner-baseline/index.ts` (nothing else is imported from outside).
Approved is only the building (`buildBaseline`, built by T170). SPEC § Draft: reading and debts is not approved: build nothing from it before its own spec task.

## Invariants
- The budget never looks better than the data: a doubtful expense counts as spending, and doubtful money in skips all rules: it is no income and lowers no cost.
- Every counted record is in exactly one place. Spending without a rule is the category `unsorted`, never dropped.
- `buildBaseline` is pure: no clock, no store; the caller passes the records, the debts and the day.
- Rules come only from the config. No name of a payee, shop, bank or employer in code, SPEC or fixtures.
- A loan without a debt is reported as absent with its reason, and its payments then count as spending, unless it is paid off. A balance is never made up.
- An item entered by hand counts before the stored one with the same id, and the result says so.
- Only booked records of on-budget accounts in whole months count. No month is made up or padded.
- Transfers come from `reconcile` and payments from `loans`; never copy their rules here (only the comparison of texts has a helper of its own; SPEC § How a rule compares). Labels are passed on, never upgraded.
- Nothing is stored and nothing is logged. No result or error holds a record id, a text from a bank or a value of a rule.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/reconcile/index.ts` (only `matchTransfers` and types), `src/loans/index.ts` (only `findLoanPayments` and types);
  only types from `src/ingest/index.ts` and `src/planner/index.ts`. Tests may also call `src/planner/index.ts` and `src/facts/index.ts`.
- Must not import: `store`, `planner-web`, `adapters/sb1`, `adapters/enable-banking`, `tax`, `actual-sync`, `alerts`; never another module's internal files.
  The spec task for reading and debts adds what it needs, `store` among others.
- No package and no `node:` built-in. No I/O.

Test only this module: `pnpm test -- src/planner-baseline`
