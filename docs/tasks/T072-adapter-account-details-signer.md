---
id: T072
title: "Enable Banking adapter: account details, signer and HTTP client"
module: adapters/enable-banking
type: feature
risk: security
spec: src/adapters/enable-banking/SPEC.md#adapter-interface
allow_deps: false
paths: []
created: 2026-12-24
---
## Goal
Build the T070 amendment of `src/adapters/enable-banking/SPEC.md` (A42 to A46, X41 to X43). `completeAuthorization` also
returns each account's name, the last 4 characters of its number and an id that stays the same across sessions, so that
the user of the app can link accounts. `createSigner` makes the signer from the text of a bank's credentials secret, and
`createHttpClient` makes the HTTP client from a `fetch` function that the caller passes in.
The spec phase first writes the source paths of the account details into § Consent, from the fact
`enable_banking.api.session_account_fields` [V].

Not in this task:
- Any code in `src/consent-command`, `aggregatorOptions` included.
- Reading the secret from disk (`src/secret-refs`), and passing in the real `fetch` (the entry files).
- New config fields, and any request to the aggregator from a test.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Risk is `security`: the task handles the signing key, personal account details and network access. [U]
- `allow_deps: false`: `node:crypto` and an injected `fetch` are enough. [L]
- The fact this task had to wait for, `enable_banking.api.session_account_fields`, is [V] (checked 2026-12-24).

To settle in the spec phase, from that fact; the proposals are not decided:
- `matchKey` from `accounts[].identification_hash`, the primary hash, which the API marks as required. Not from
  `identification_hashes`, because not all of those identify one account uniquely. [U]
- `name` from `accounts[].details` (the account's description), then `accounts[].product` when there is no usable
  description. `accounts[].name` holds the holder's name, which does not tell one person's accounts apart. [U]
- `numberEnd` from `accounts[].account_id.iban`, then `accounts[].account_id.other.identification`. Whether every
  `scheme_name` may be used, or only an account number such as `BBAN`, is open. [U]
- A43 and X41 to X43 must also cover the fallbacks, and an `account_id` or `other` that is not an object. [U]
- The text about the paths in § Consent, the T070 amendment and § Open questions is brought in line with the fact. [L]
