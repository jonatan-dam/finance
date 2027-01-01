# src/import-command

Purpose: Composition root of one import run: config, facts, secrets, store, one route per configured bank, one call of
`runImport`, and one line per account. An outside scheduler starts it often (ADR 0019).
Read SPEC.md first. Public API: `src/import-command/index.ts` (nothing else is imported from outside).

## Invariants
- `runImportCommand` never rejects. Exit codes: 0 all imported or nothing to do, 1 refused before any request, 2 needs
  attention.
- `runImport` is called at most once. The due rule, the daily limit, pauses and recovery belong to `src/ingest`: never repeat
  them here, and add no lock.
- A problem of one bank never stops another bank. The bank gets a line on stderr and its accounts `bank-problem`.
- Every configured account has exactly one line, also one whose bank was left out of the run: missing data is never silent.
  An answer that is not complete is shown in that line and gives 2.
- Output holds only configured account and bank ids, counts, reasons, kinds and codes: never an amount, balance, date,
  description, record id, consent id, uid, address, token or secret. A refusal never repeats an argument.
- The stored consent of an aggregator bank is only read, through `readBankConsent`. The stored access of an SB1 bank is read through
  `readSb1Consent` and changes only through `refreshSb1Access`, after the attempt of one of its accounts was saved.
- No rate, limit or tax literal in code; read it from data/ by fact id. An unknown fact is never replaced by a default: it is a refusal
  when the run or an aggregator bank needs it, and a problem of the bank when only an SB1 bank needs it. Without `sb1.personal_client.pending_transactions` the
  import goes on, and no pending item counts as vanished.
- No bank name and no bank-specific branch in code (ADR 0003).
- Money is integer øre; never a float for money.
- No real data. Synthetic fixtures only, each with "_synthetic": true. Never test against the aggregator.
- Banks with the adapter `sb1` (SPEC § Banks on the SB1 route, IB1 to IB12; specified in T185, built by T186): a fact, setting, secret
  or stored access that only such a bank needs is a problem of that bank, never a refusal. After a problem nothing is sent for it, and
  its stored access does not change.
- An access token is only in memory, in the route: never in a line, an error or the store. No token of one route goes to the other.
- One HTTP client, `io.http`, serves both routes.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts`, `src/secret-refs/index.ts` (only in
  `start.ts`), `src/store/index.ts`, `src/adapters/enable-banking/index.ts`, `src/adapters/sb1/index.ts`,
  `src/ingest/index.ts`, `src/consent-command/index.ts` (only `readBankConsent`, `aggregatorOptions`, `readSb1Consent`,
  `refreshSb1Access`, `sb1LoginOptions` and `sb1ReaderOptions`).
- No package, no `node:` built-in, no global `process`. Only the entry file `main.ts` may import `node:module`, `node:path` and
  `node:crypto` and use the global `process`, `import.meta` and `fetch`; of the app it imports only this module's index file and that of
  `src/adapters/enable-banking`.
- Nothing imports this module but its entry file and its tests. Nothing imports `main.ts`.
- The repository's own facts name the real aggregator: tests use a synthetic facts file.

## Entry file `main.ts` (SPEC §Entry file, T081)
- It refuses to start without `--disable-sigusr1` in `process.execArgv`, before anything else (ADR 0017).
- Right after that it refuses to start when `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` is set, whatever the value: one fixed
  message, before any other file of the app is loaded (T082).
- Stop signal handlers stay until the end: the account that has started is always finished.
- It ends with `process.exit`, but only after both outputs have taken every line: a timed-out request can otherwise keep the
  process alive for long.
- A closed stdout or stderr never ends the process.
- `repoDir` and the facts file come from the location of `main.ts`, never from the working directory.
- It holds no import logic. Its tests start the repository's own `main.ts` only where the command ends before the store is
  opened; every other test starts a copy with a synthetic facts file and a server on localhost (SPEC § Acceptance criteria).
- The check by hand (SPEC §Check by hand) is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/import-command`
