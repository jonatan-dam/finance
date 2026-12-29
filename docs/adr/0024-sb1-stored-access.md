# ADR 0024: Stored access on the SB1 route

- Status: accepted (2026-12-29, owner)
- Date: 2026-12-28

## Context

On the SB1 route (ADR 0003) a login gives a refresh token, and each run gets a short access token with it (facts
`sb1.personal_client.refresh_token_lifetime` and `.access_token_lifetime` [V]). A refresh can give a new refresh token. Whether the old one still
works then is unknown [?] (fact `sb1.personal_client.api.token_answer`), so two refreshes at the same time, or a lost answer, can cost the user
a new login. Whether a refresh gives a new period [?] (fact `sb1.personal_client.refresh_rolls_forward`) and whether the app can end the access at
the bank [?] (fact `sb1.personal_client.api.revocation`) are unknown too. ADR 0020 describes consents at the aggregator, where the app can end a session.

## Decision

- The refresh token is kept where ADR 0020 keeps a session id: in the sealed document per bank, with the encryption of ADR 0011. There is no new
  table, key or file. The document has a mark for its route, so that no reader takes one kind for the other. Stored documents are not rewritten.
- Only one process refreshes at a time: it first saves a claim, with a time limit, in the same document.
- A new refresh token is saved before the access token of the same answer is handed out. It replaces only the token that was sent for it.
- An access token is never stored.
- The end of the access is counted from the last login, unless a checked fact says that a refresh gives a new period. A refused refresh ends the
  access at once in the store.
- Access that the app gives up is forgotten, and only its latest possible end is kept and shown. The user ends it at the bank.

## Consequences

- An answer that is lost, or a new token that cannot be saved, can cost a new login. Nothing in the app can prevent that.
- After a crash during a refresh, the next refresh of that bank waits until the claim has run out.
- A warning can come too early, and never too late as far as the checked facts tell.
- If the API turns out to have a request that ends the access, a decision is needed on whether to keep given-up tokens until it is sent.
- A backup holds the refresh token too, sealed (ADR 0022). After a restore the bank may refuse it, and the user logs in again.

## Sources

- `src/consent-command/SPEC.md` § Login on the SB1 route (T134) and `src/adapters/sb1/SPEC.md` § Login and tokens (T133).
- ADR 0003, ADR 0011, ADR 0012, ADR 0020 and ADR 0022 (this repository). They stay as they are.
- The facts named above, in `data/facts.json`, with their labels and dates.
