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
- Every configured account has exactly one line, also one without a route: missing data is never silent.
- Output holds only configured account and bank ids, counts, reasons, kinds and codes: never an amount, balance, date,
  description, record id, consent id, uid, address, token or secret. A refusal never repeats an argument.
- The stored consents are only read, through `readBankConsent`.
- No rate, limit or tax literal in code; read it from data/ by fact id. An unknown fact is a refusal, never a default.
- No bank name and no bank-specific branch in code (ADR 0003).
- Money is integer øre; never a float for money.
- No real data. Synthetic fixtures only, each with "_synthetic": true. Never test against the aggregator.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts`, `src/secret-refs/index.ts` (only in
  `start.ts`), `src/store/index.ts`, `src/adapters/enable-banking/index.ts`, `src/ingest/index.ts`,
  `src/consent-command/index.ts` (only `readBankConsent` and `aggregatorOptions`).
- No package, no `node:` built-in. Only the entry file `main.ts` may import `node:module` and `node:path` and use the global
  `process`, `globalThis` and `import.meta`.
- Nothing imports this module but its entry file and its tests. Nothing imports `main.ts`.

## Entry file `main.ts` (SPEC §Entry file)
- It refuses to start without `--disable-sigusr1` in `process.execArgv`, before anything else (ADR 0017).
- Its tests run a copy of the program with a synthetic facts file whose base URL is a port on 127.0.0.1. The repository's own
  facts name the real aggregator, so a test with them must end before the facts are read.

The check by hand (SPEC §Check by hand) is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/import-command`
