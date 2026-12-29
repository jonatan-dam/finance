# src/loan-command

Purpose: Composition root for the balances of the loans: config, facts, the two store secrets and the store; shows the newest balance of each loan next to its
forecast, and enters or withdraws a balance after questions in the terminal. T144 is the spec, T146 builds the function; nothing starts it until the entry file is built.
Read SPEC.md first. Public API: `src/loan-command/index.ts` (nothing else is imported from outside).

## Invariants
- `runLoanCommand` never rejects. Exit codes: 0 shown or stored; 1 refused at the start, or an exception before anything was stored; 2 a loan with `error`, or an
  entry that was not stored. A large difference, `no forecast` and `no balance` never change the code.
- What an entry holds, which one counts and how it is compared belongs to `src/loans`: never repeat or adjust it here. This module computes no amount.
- Nothing is stored without the exact answer `yes` after the summary. One command adds at most one entry; it never changes or deletes one.
- A day or an amount is never taken from an argument, a file or a pipe: only from a question in a terminal.
- An amount that can be read in two ways is refused, never guessed (SPEC § Questions, Amount). A point or comma never separates groups.
- A balance that cannot be compared is named as such, with its reason; never as within tolerance.
- Stored entries that are not valid or cannot be read are an error for that loan: never skipped, and nothing is added to them.
- Without `--show-amounts`, `show` prints loan ids, fixed words, kinds, reasons and codes only: never an amount, a day, a rate or a fact id. The option is refused when stdout is
  not a terminal, before the config is read.
- A line on stderr never holds a stored or typed amount or day, nor any other answer. A refusal never repeats an argument.
- Never a nickname, lender, secret or path in the output (only the lines of `formatConfigIssues` name the config file).
- Today is the calendar day in `sync.timezone`, read once per command from the injected `now`.
- It contacts no bank and no Actual server and opens no port.
- Money is integer øre; never a float for money. Amounts are printed with core's `toDecimalString`.
- No rate, limit or tax literal in code; read it from data/ by fact id. Show a fact's label as it is stored.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts` (only `loadFacts` and types), `src/secret-refs/index.ts` (only in `start.ts`),
  `src/store/index.ts` (only `openStore` and types), `src/loans/index.ts` (only `createLoanBalance`, `readLoanBalances`, `compareLoanBalances` and types).
- No package, no `node:` built-in, no global `process`, no timer, no `fetch`, no real clock. The task that builds the entry file says what that file may use.
- Nothing imports this module but its tests and, once it is built, its entry file.

Test only this module: `pnpm test -- src/loan-command`
