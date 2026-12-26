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
- No bank name and no bank-specific branch in code (ADR 0003).
- No real data. Synthetic fixtures only, each with "_synthetic": true. Never test against the aggregator.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts`, `src/secret-refs/index.ts`,
  `src/store/index.ts`, `src/adapters/enable-banking/index.ts`.
- No package. No `node:` built-in, except `node:module`, `node:path` and `node:crypto` in the entry file `main.ts`.
- Only the import command (`src/import-command`) may import this module, through `index.ts`. Nothing imports `main.ts`.

The check by hand (SPEC §Check by hand) is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/consent-command`
