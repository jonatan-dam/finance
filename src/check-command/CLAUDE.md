# src/check-command

Purpose: Composition root of one balance check: config, the two store secrets, store, one call each of `checkBalances` and
`findTransfers`, one line per account and one for the transfers. Then `data/`, one call of `taxCardGap` and the line of the tax card.
With `--show-imports` also `storedImportProgress` for each account, and a line for each import before that of the transfers (T107).
Read SPEC.md first. Public API: `src/check-command/index.ts` (nothing else is imported from outside).

## Invariants
- `runCheckCommand` never rejects. Exit codes: 0 every account `equal`, `unconfirmed` or `unknown`, and neither the transfers nor the tax card `error`;
  1 refused; 2 an account is `mismatch` or `error`, or the transfers or the tax card are `error`. Transfers `not-configured` and ambiguous groups never change the code (T095).
  Of the tax card only `error` (`data/` cannot be loaded) gives 2; a gap of any size and `unknown` never change the code (T102).
  With `--show-imports` an import that is `error` gives 2 too; `never tried`, `never imported` and any day never change the code (T107).
- The command never judges an import: it reads no consent, no clock, no route and not `alerts.import_max_age_days`.
- How balances are compared and transfers are matched belongs to `src/reconcile`, and the gap to `src/tax`: never repeat or adjust it
  here. The command never judges the gap: it does not read `alerts.tax_card_gap_ore`.
- Every configured account has its line, and an `unknown` one is always named as such, never as `equal`. The line of the transfers
  comes after them. The line of the tax card is always the last one, also when no account is configured.
- Without an option, output holds only configured account ids, kinds, reasons, codes and counts: never an amount or a date, and of the
  tax card never the size or direction of a gap, the income year or the source of an unknown value.
- `--show-amounts` adds only days and differences, and to the line of the tax card what SPEC §Output names. `--show-transfers` adds only the account ids, booking dates and amounts of pairs and
  ambiguous groups. `--show-imports` adds only the lines of the imports: account id, and the imported day, the day of the last attempt or
  a code; nothing else of the stored state. They are independent. Each is refused when stdout is not a terminal, before the config is read.
- Never a balance, description, record id, `rawRef`, nickname, secret or path in the output (only the lines of
  `formatConfigIssues` name the config file). A record's `id` can hold its text, so it is never printed. A refusal never repeats an
  argument.
- The command writes no row of the store. Only `openStore` can create or migrate the file (SPEC §Effect on the store).
- It contacts no bank and no Actual server and opens no port. It reads `data/` only through `loadData`, after every refusal is ruled
  out, and never prints an issue or a path of it.
- Money is integer øre; never a float for money. Amounts are printed with core's `toDecimalString`.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/secret-refs/index.ts` (only in `start.ts`), `src/store/index.ts`,
  `src/ingest/index.ts` (only `storedImportProgress` and types, T107),
  `src/reconcile/index.ts` (only `checkBalances`, `findTransfers` and types), `src/facts/index.ts` (only `loadData` and types),
  `src/tax/index.ts` (only `taxCardGap` and types).
- No package, no `node:` built-in, no global `process`. Only the entry file `main.ts` may import `node:module` and `node:path` and use
  the global `process` and `import.meta`; of the app it imports only this module's index file.
- Nothing imports this module but its entry file and its tests. Nothing imports `main.ts`.

## Entry file `main.ts` (SPEC §Entry file, T094)
- It refuses to start without `--disable-sigusr1` in `process.execArgv`, before anything else (ADR 0017).
- Right after that it refuses to start when `NODE_DEBUG` is set, whatever the value, before any other file of the app is loaded.
- Stdout is a terminal only when `process.stdout.isTTY` is exactly `true`: a doubt never prints amounts or days.
- No signal handler: a signal ends the process at once, which is safe because the command only reads.
- A closed stdout or stderr never changes the exit code. No `process.exit`: the process ends when all output is written.
- `repoDir` and `dataDir` come from the location of `main.ts`, never from the working directory. It holds no logic of the check.
- The check by hand (SPEC §Check by hand) is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/check-command`
