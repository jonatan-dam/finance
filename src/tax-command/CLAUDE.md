# src/tax-command

Purpose: Composition root of the tax projection: config, `data/`, the stored loan interest and the downloaded withholding tables, one call of `projectTax`, its lines and an exit code.
Read SPEC.md first. Public API: `src/tax-command/index.ts` (nothing else is imported from outside). T211 is the spec; no code yet. The code waits for `projectTax` and for `loanInterestOfYear`: compare SPEC.md with their specs first.

## Invariants
- `runTaxCommand` never rejects. Exit codes: 0 a result was shown, also an unknown one and whatever its size; 1 refused, or an exception, with nothing on stdout; 2 a result was shown and a line says `error`.
- Every form of the output says first that it is an estimate, and names the lowest label and everything that is not covered. It never gives advice about the tax card and never judges a difference.
- Unknown is never shown as 0 and always has its reason. Unknown withholding never hides a known tax, or the other way round.
- How tax, withholding and interest are estimated belongs to `src/tax` and `src/loan-interest`: never repeat or adjust it here. This module computes no amount.
- Without `--show-amounts`: no amount, day, share, table number or rate, and no size or direction of the difference. The option is refused when stdout is not a terminal, before the config is read.
- Never a nickname, lender, account id, record, text from a bank, detection rule, secret or path in the output (only the lines of `formatConfigIssues` name the config file). A refusal never repeats an argument.
- The store is opened exactly when a loan is configured, also when an entered interest counts. No row is written. Without a loan the command needs no secret.
- The tables are read only for a table card. A missing file is `none`, and one that cannot be used is `error`. No percentage and no other year takes their place. It never downloads.
- `now` is read once, after the store was read, and only with a loan. Today is the calendar day in `sync.timezone`.
- No network, no port, no bank, no Actual server.
- Money is integer øre; never a float for money. Amounts are printed with core's `toDecimalString`.
- No rate, limit or tax literal in code; read it from data/ by fact id. Show a label as it is stored.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import, besides types, only: `src/core/index.ts`; `src/config/index.ts` (`configPathFromEnv`, `loadConfig`, `formatConfigIssues`); `src/facts/index.ts` (`loadData`, `pinnedTables`); `src/secret-refs/index.ts` (only in `start.ts`);
  `src/store/index.ts` (`openStore`, `loadWithholdingTables`); `src/loan-interest/index.ts` (`readLoanInterestData`, `loanInterestOfYear`); `src/tax/index.ts` (`parseWithholdingTables`, `withholdingRules`, `projectTax`).
- Must not import: `src/loans`, `src/ingest`, `src/check-command` or another command; never another module's internal files.
- No package, no `node:` built-in, no global `process` or `console`, no timer, no `fetch`, no real clock. `Intl` only in `day.ts`. The entry file gets its own rules from its own task.
- Nothing imports this module but its tests and, later, its entry file.

Test only this module: `pnpm test -- src/tax-command`
