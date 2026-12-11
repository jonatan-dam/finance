# src/planner

Purpose: Pure "what if" budget planner (ADR 0007): baseline plus changes gives net income, debt costs, a suggested budget with locked edits, lending-rule checks and an interest-deduction estimate.
Read SPEC.md first. Public API: `src/planner/index.ts` (nothing else is imported from outside).

## Invariants
- Pure: no I/O, no clock, no randomness. The caller passes facts, withholding rules, the baseline and options.
- Suggestions follow the fixed rules in SPEC.md, never AI (ADR 0005).
- An edited (locked) value is never overwritten; the rest rebalances by the SPEC's rule.
- Budget identity holds exactly in øre: fixed + debt + savings + categories + unallocated − shortfall = net income.
- A lending check with an unknown fact is `unknown`, never pass or fail. Labels are passed through, never upgraded.
- Amortisation comes from `loans` and withholding from `tax`; never copy their arithmetic here.
- Results are estimates for planning, not advice. Never writes to Actual Budget or real data.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/facts/index.ts`, `src/tax/index.ts`, `src/loans/index.ts`.
- Must not import: `config`, `store`, `adapters/sb1`, `adapters/enable-banking`, `ingest`, `reconcile`, `actual-sync`, `alerts`, `planner-web`; never another module's internal files.
- No I/O of any kind; `planner-web` reads and saves through `store` and calls this module.

Test only this module: `pnpm test -- src/planner`
