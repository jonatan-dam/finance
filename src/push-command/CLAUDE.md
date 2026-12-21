# src/push-command

Purpose: Composition root of a push to Actual Budget: config, records file, secrets, store, client, `runPush`, saving
the `pushed` lists, and the summary.
Read SPEC.md first. Public API: `src/push-command/index.ts` (nothing else is imported from outside).

## Invariants
- `runPushCommand` never rejects. Exit codes: 0 all done, 1 refused before a client was made, 2 needs attention.
- A `pushed` list is saved only for a `done` account, under its configured Actual account id, and never in preview.
- Whenever the client's `open` was called, `close` is called before the command resolves. A stop signal calls `close`
  at once.
- Output holds only configured account ids, counts, steps, kinds and reasons: never a record id, description, amount,
  date, balance, Actual account id, budget id, server address, path or secret.
- A refusal never repeats an argument or a value from a file.
- The records file must be marked `"_synthetic": true`. The command reads no bank and does no fetch.
- Money is integer øre; never a float for money.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/secret-refs/index.ts`, `src/store/index.ts`,
  `src/actual-sync/index.ts`.
- No `node:` built-in, no package. Disk only through those modules. Only the entry file `main.ts` may import `node:module`
  and `node:path` and use the global `process` and `import.meta`.
- Nothing imports this module but its entry file and its tests. Nothing imports `main.ts`.

## Entry file `main.ts` (SPEC §Entry file)
- It refuses to start without `--disable-sigusr1` in `process.execArgv`, before anything else (ADR 0017).
- Stop signal handlers stay until the end: a second signal never interrupts the clean-up of the budget copy.
- A closed stdout or stderr never ends the process.
- It holds no push logic. The check by hand (SPEC §Check by hand) is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/push-command`
