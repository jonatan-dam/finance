# src/push-command

Purpose: Composition root of a push to Actual Budget: config, secrets, store, stored records (or a synthetic records file),
client, `runPush`, saving the `pushed` lists, and the summary.
Read SPEC.md first. Public API: `src/push-command/index.ts` (nothing else is imported from outside).

## Invariants
- `runPushCommand` never rejects. Exit codes: 0 all done, 1 refused before a client was made, 2 needs attention. A balance that is
  `mismatch` or `error` gives 2; `unconfirmed` and `unknown` do not change the code, so 0 does not mean that every balance is right.
- A `pushed` list is saved only for a `done` account, under its configured Actual account id, and never in preview.
- Whenever the client's `open` was called, `close` is called before the command resolves. A stop signal calls `close`
  at once.
- Output holds only configured account ids, counts, steps, kinds and reasons: never a record id, description, amount,
  date, balance, Actual account id, budget id, server address, path or secret. Only `--show-amounts`, which needs a terminal, adds the day
  and the difference to the lines about the balances, and never a balance.
- Only a push of stored records compares Actual's balance with the bank's (SPEC §Balance in Actual). The stored balances of an account are
  read right before its records. The comparison holds back no push and changes no client call, saved list or other line. Its rules are
  in `src/reconcile`; this module has only the order, the lines and the exit code.
- A refusal never repeats an argument or a value from a file.
- Without `--records` the source is the store, read only through `storedRecords` of `src/ingest`; with it, only the file. Never
  both (SPEC §Source of the records, T084). The command only reads the import data.
- An account whose stored records cannot be read is left out of the run and gives exit code 2, or 1 when that is every mapped
  account. Never push it with an empty or partial list: it would look `done`.
- The records file is a test input and must be marked `"_synthetic": true`. The command contacts no bank and does no fetch.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/secret-refs/index.ts`, `src/store/index.ts`,
  `src/actual-sync/index.ts`, `src/ingest/index.ts` (only `storedRecords` and types), `src/reconcile/index.ts` (only
  `readStoredBalances`, `checkActualBalance` and types).
- No `node:` built-in, no package. Disk only through those modules. Only the entry file `main.ts` may import `node:module`
  and `node:path` and use the global `process` and `import.meta`.
- Nothing imports this module but its entry file and its tests. Nothing imports `main.ts`.

## Entry file `main.ts` (SPEC §Entry file)
- It refuses to start without `--disable-sigusr1` in `process.execArgv`, before anything else (ADR 0017).
- Stop signal handlers stay until the end: a second signal never interrupts the clean-up of the budget copy.
- A closed stdout or stderr never ends the process.
- It holds no push logic. The check by hand (SPEC §Check by hand) is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/push-command`
