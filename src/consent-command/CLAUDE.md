# src/consent-command

Purpose: Composition root for bank consents at the aggregator: give, renew, status, revoke, and the links from a consent's
accounts to configured accounts. Also gives the import command each bank's consent and links.
Read SPEC.md first. Public API: `src/consent-command/index.ts` (nothing else is imported from outside).

## Invariants
- Every session that may be open at the aggregator is in the store before the next step: `mayBeOpen` before the exchange,
  `toEnd` right after it, `current` only once its accounts are linked (ADR 0020).
- An earlier consent stays in use until the new one is linked and saved. Only then is the old session ended.
- At a renewal, a link that is dropped or changed is saved only after the full word `yes`. That includes a link without a match
  key when the other keys tell that it is another account (T077). A suggestion is never used without an answer.
- `runConsentCommand` never rejects. Exit codes: 0 done, 1 refused before any request or change, 2 needs attention.
- The pasted address is read hidden, from a terminal only, and is never shown, stored, logged or repeated.
- Session ids, codes, states, uids, match keys and secrets never appear in output. Names and number ends of accounts appear
  only in prompts and are never stored.
- `readBankConsent` never returns a session id. It never writes.
- A stored document that is not valid is never repaired; only `revoke --forget` replaces it.
- `status` without `--check` sends no request and writes nothing. `status --check` never changes `current`.
- `revoke` takes the consent out of use before its first request. `revoke --forget` sends no request.
- No rate, limit or tax literal in code; read it from data/ by fact id. An unknown fact is a refusal, never a default.
- Banks with the adapter `sb1` (SPEC § Login on the SB1 route, T134, ADR 0024). T155 builds reading and refreshing, T156 `status`,
  `status --check`, `revoke` and `revoke --forget`, T178 `give`:
  - `give` reads every fact, also those of the reader, before it prints an address. It saves a note in `mayBeOpen` before the exchange, and the
    refresh token in `unlinked` with its end in `mayBeOpen` before it asks for the accounts. `current` changes only once they are linked.
  - The refresh token is only in the sealed document of the bank. An access token is never stored, and never in a line or an error.
  - One refresh at a time per bank: a claim is saved first. A new refresh token is saved before the access token is given out, and
    replaces only the token that was sent for it.
  - The kind of a document follows from its key `route`, never from the config. A document of the other route is never used or changed;
    only `revoke --forget` replaces it. An empty document of either route counts as empty for both.
  - `status --check` refreshes once, also after the counted end; no other command does. `status`, `revoke` and `--forget` send nothing.
  - The app cannot end the access at the bank. It says until when it may last. The rules about sessions above are for the aggregator.
- No bank name and no bank-specific branch in code (ADR 0003).
- No real data. Synthetic fixtures only, each with "_synthetic": true. Never test against the aggregator.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts`, `src/secret-refs/index.ts`,
  `src/store/index.ts`, `src/adapters/enable-banking/index.ts` and `src/adapters/sb1/index.ts` (T155; not `main.ts`).
  Only `main.ts` may also import `src/terminal/index.ts` (T149).
- No package. No `node:` built-in, except `node:module`, `node:path` and `node:crypto` in the entry file `main.ts`.
- Only `main.ts` uses the global `process`, `import.meta`, the global `fetch` and the real clock. Of the app it imports only
  `index.ts`, `src/terminal/index.ts` and the adapter's index file.
- Only the import command (`src/import-command`) and the alert command (`src/alert-command`, not built yet; only `readBankConsent`)
  may import this module, through `index.ts`. Nothing imports `main.ts`.

## Entry file `main.ts` (SPEC §Entry file, T078)
- `main.ts` refuses to start without `--disable-sigusr1` in `process.execArgv`, before anything else (ADR 0017).
- Right after that it refuses to start when `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` is set, whatever the value: one fixed
  message, before any other file of the app is loaded (T082).
- Stop signal handlers stay until the end: the ending of sessions always finishes. Ctrl+C in raw mode is a character, not a
  signal, so `src/terminal` reports it.
- It ends with `process.exit`, but only after both outputs have taken every line. A closed output never ends the process.
- The rules for what is typed or pasted at a question are in `src/terminal/CLAUDE.md`.
- Tests start the repository's own `main.ts` only for commands that send no request; every other test starts a copy with a
  synthetic facts file and a server on localhost (SPEC § Acceptance criteria).

The check by hand (SPEC §Check by hand) is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/consent-command`
