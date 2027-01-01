# src/adapters/sb1

Purpose: Reads accounts, balances and transactions through SpareBank 1's Personlig klient API.
Read SPEC.md first. Public API: `src/adapters/sb1/index.ts` (nothing else is imported from outside).
Login, tokens and HTTP client: built by T135 (LT1 to LT12). § Fetching (spec T160, SF1 to SF12): built by T177, `createSb1Reader`.
§ Parsing and profiles (spec T179, SP1 to SP11): `parseTransactions`, `parseBalance`, `checkBank`. Built by T180.
§ Cut lists (spec T190, CL1 to CL10): how a list is shown to be whole without a known row limit. Built by T201.

## Invariants
- Read-only: never calls a transfer or payment endpoint, even though one is documented [V]. The closed list of requests: POST to the token address, GET for the list of accounts, GET for the transactions of one account.
- Never sees BankID credentials; the browser login is done by the user of the app.
- Tokens, codes, states, the client id and secret, account ids and answers are never logged or put in an error. `createClient` is the only function that sees the text of the secret.
- Tokens go in and out as values. The adapter stores nothing; a new refresh token is marked `saveFirst`, and the caller saves it before the access token is used.
- The end of the access is never assumed to be later than is known: without a checked fact, a refresh gives no new period.
- A POST is never sent twice. Only a GET is retried. No redirect is followed.
- Fetch (I/O) returns texts to store; parsing is pure and separate, so answers are stored before parsing. The answer with the transactions is kept unchanged, with the days of its window and the two numbers that can show that its list is whole.
- The balance comes from the list of accounts. Only three members of the one entry are kept for storing: never another account, a name, a number or the holder.
- An answer with errors, or with a list that was not shown to be whole (`not-shown`), is never complete: its window does not count as imported, and no stored item vanishes because of it. The parser works this out again from the stored text.
- At most one extra request for each account, for a longer period, sent once and after the balance. It takes the place of a retry that was not needed. No `rowLimit` is sent.
- `incomplete` says why an answer is not complete, and `pendingComplete` is then false. An item that cannot be read with certainty is skipped and reported, never guessed. It counts as NOK only when nothing in it speaks of another currency.
- The booking date is the day a transaction was performed (`transaction_date`), counted in `Europe/Oslo`: the list has no booking date, and the API selects by that day. No other `booking_date_field` is accepted.
- `transaction_id` and `non_unique_id` are not in `fields` and are refused in a profile: the first is not persistent [V], the second is unknown [?]. A `stable_id_field` is refused whatever it names: no id is known to be stable.
- Credit cards and pension agreements (entries without an owner) are counted and not listed until a checked fact says that their key works for transactions.
- Public API facts (addresses, paths, codes, lifetimes) arrive through options; the adapter never imports `facts`. What the API leaves open [?] is never guessed.
- Output uses the shared adapter types from `core`; no bank name or bank-specific branch in code (ADR 0003).
- Money is integer øre; never a float for money. A JSON number is read as its text in the body.
- No rate, limit or tax literal in code; read it from data/ by fact id.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## Imports
- May import: `src/core/index.ts`, `src/config/index.ts`.
- Must not import: `facts`, `adapters/enable-banking`, `ingest`, `reconcile`, `loans`, `tax`, `actual-sync`, `alerts`, `store`; never another module's internal files.
- Network I/O to the bank API only, through an injected `HttpClient`; no global `fetch`, no disk access. Adapters never import each other, so this module has its own HTTP client.

Test only this module: `pnpm test -- src/adapters/sb1`
