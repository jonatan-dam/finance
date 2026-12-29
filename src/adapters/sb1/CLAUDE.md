# src/adapters/sb1

Purpose: Reads accounts, balances and transactions through SpareBank 1's Personlig klient API.
Read SPEC.md first. Public API: `src/adapters/sb1/index.ts` (nothing else is imported from outside).
Its § Draft: fetching and parsing is not approved: build nothing from it before a follow-up spec task has completed it (T133).

## Invariants
- Read-only: never calls a transfer or payment endpoint, even though one is documented [V]. The only POST goes to the token address; every request to the API itself is a GET.
- Never sees BankID credentials; the browser login is done by the user of the app.
- Tokens, codes, states, the client id and secret, account ids and answers are never logged or put in an error. `createClient` is the only function that sees the text of the secret.
- Tokens go in and out as values. The adapter stores nothing; a new refresh token is marked `saveFirst`, and the caller saves it before the access token is used.
- The end of the access is never assumed to be later than is known: without a checked fact, a refresh gives no new period.
- A POST is never sent twice. Only a GET is retried. No redirect is followed.
- Fetch (I/O) returns raw bodies; parsing is pure and separate, so raw answers are stored before parsing.
- Public API facts (addresses, paths, codes, lifetimes) arrive through options; the adapter never imports `facts`. A name of the API that is still [?] is never guessed.
- Output uses the shared adapter types from `core`; no bank name or bank-specific branch in code (ADR 0003).
- Money is integer øre; never a float for money. A JSON number is read as its text in the body.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`.
- Must not import: `facts`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `tax`, `actual-sync`, `alerts`, `store`; never another module's internal files.
- Network I/O to the bank API only, through an injected `HttpClient`; no global `fetch`, no disk access. Adapters never import each other, so this module has its own HTTP client.

Test only this module: `pnpm test -- src/adapters/sb1`
