# src/check-command

Purpose: Composition root of one balance check: config, the two store secrets, store, one call of `checkBalances`, and one line
per account.
Read SPEC.md first. Public API: `src/check-command/index.ts` (nothing else is imported from outside).

## Invariants
- `runCheckCommand` never rejects. Exit codes: 0 every account `equal`, `unconfirmed` or `unknown`; 1 refused; 2 an account is
  `mismatch` or `error`.
- How balances are compared belongs to `src/reconcile`: never repeat or adjust it here.
- Every configured account has its line, and an `unknown` one is always named as such, never as `equal`.
- Without `--show-amounts`, output holds only configured account ids, kinds, reasons, codes and counts: never an amount or a date.
- `--show-amounts` adds only days and differences, and is refused when stdout is not a terminal, before the config is read.
- Never a balance, record, description, record id, `rawRef`, nickname, secret or path in the output (only the lines of
  `formatConfigIssues` name the config file). A refusal never repeats an argument.
- The command writes no row of the store. Only `openStore` can create or migrate the file (SPEC §Effect on the store).
- It contacts no bank and no Actual server, reads no fact and opens no port.
- Money is integer øre; never a float for money. Amounts are printed with core's `toDecimalString`.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/secret-refs/index.ts` (only in `start.ts`), `src/store/index.ts`,
  `src/reconcile/index.ts` (only `checkBalances` and types).
- No package, no `node:` built-in, no global `process`. The entry file comes with its own task, which says what it may use.
- Nothing imports this module but its entry file and its tests.

Test only this module: `pnpm test -- src/check-command`
