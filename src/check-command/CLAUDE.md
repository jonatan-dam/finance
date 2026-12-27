# src/check-command

Purpose: Composition root of one balance check: config, the two store secrets, store, one call each of `checkBalances` and
`findTransfers`, one line per account and one for the transfers.
Read SPEC.md first. Public API: `src/check-command/index.ts` (nothing else is imported from outside).

## Invariants
- `runCheckCommand` never rejects. Exit codes: 0 every account `equal`, `unconfirmed` or `unknown` and the transfers not `error`;
  1 refused; 2 an account is `mismatch` or `error`, or the transfers are `error`. Transfers `not-configured` and ambiguous groups never change the code (T095).
- How balances are compared and transfers are matched belongs to `src/reconcile`: never repeat or adjust it here.
- Every configured account has its line, and an `unknown` one is always named as such, never as `equal`. The line of the transfers
  comes after them.
- Without an option, output holds only configured account ids, kinds, reasons, codes and counts: never an amount or a date.
- `--show-amounts` adds only days and differences. `--show-transfers` adds only the account ids, booking dates and amounts of pairs and
  ambiguous groups. They are independent. Each is refused when stdout is not a terminal, before the config is read.
- Never a balance, description, record id, `rawRef`, nickname, secret or path in the output (only the lines of
  `formatConfigIssues` name the config file). A record's `id` can hold its text, so it is never printed. A refusal never repeats an
  argument.
- The command writes no row of the store. Only `openStore` can create or migrate the file (SPEC §Effect on the store).
- It contacts no bank and no Actual server, reads no fact and opens no port.
- Money is integer øre; never a float for money. Amounts are printed with core's `toDecimalString`.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/secret-refs/index.ts` (only in `start.ts`), `src/store/index.ts`,
  `src/reconcile/index.ts` (only `checkBalances`, `findTransfers` and types).
- No package, no `node:` built-in, no global `process`. Only the entry file `main.ts` may import `node:module` and `node:path` and use
  the global `process` and `import.meta`; of the app it imports only this module's index file.
- Nothing imports this module but its entry file and its tests. Nothing imports `main.ts`.

## Entry file `main.ts` (SPEC §Entry file, T094)
- It refuses to start without `--disable-sigusr1` in `process.execArgv`, before anything else (ADR 0017).
- Right after that it refuses to start when `NODE_DEBUG` is set, whatever the value, before any other file of the app is loaded.
- Stdout is a terminal only when `process.stdout.isTTY` is exactly `true`: a doubt never prints amounts.
- No signal handler: a signal ends the process at once, which is safe because the command only reads.
- A closed stdout or stderr never changes the exit code. No `process.exit`: the process ends when all output is written.
- `repoDir` comes from the location of `main.ts`, never from the working directory. It holds no logic of the check.
- The check by hand (SPEC §Check by hand) is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/check-command`
