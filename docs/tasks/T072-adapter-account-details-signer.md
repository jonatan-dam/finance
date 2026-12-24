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
Build the T070 amendment of `src/adapters/enable-banking/SPEC.md` (A42 to A46, X41 to X45). `completeAuthorization` also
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
From `src/adapters/enable-banking/SPEC.md` § Acceptance criteria, T070 amendment (completed in T072). The three new keys
amend X27 and X37 (there all three are null); the test-writer updates the tests of those two examples.

- [ ] A42 `completeAuthorization` returns `name`, `numberEnd` and `matchKey` for each account with a uid, from the sources
      and by the rules of §Consent (X41 to X45). Whatever these sources hold (absent, null, a number, an array, an object,
      text that is too long), and also when `account_id` or `account_id.other` is not an object, the answer stays `ok`,
      and a detail without a usable source is null.
- [ ] A43 With distinctive markers in every source field and in `name`, `all_account_ids` and `identification_hashes`, no
      log entry and no error holds a marker. The returned session holds nothing from `name`, `all_account_ids`,
      `identification_hashes` or an `other` whose scheme is not `BBAN`, and of the number only its last 4 characters.
- [ ] A44 `createSigner` accepts the id line and an RSA key made by the test, as PKCS#8 and as PKCS#1, with `\n` and with
      `\r\n`. Its `sign` gives a signature that the public key verifies as RS256, and `keyId` is the first line.
- [ ] A45 `createSigner` gives `invalid-credentials` for: an empty text, only an id, only a PEM, an id with a space or of
      129 characters, two PEM blocks, a public key, an encrypted key, an EC key, an RSA key of 1024 bits, and a damaged
      PEM. No error, and no `JSON.stringify` or `util.inspect` of a result, holds a part of the PEM.
- [ ] A46 `createHttpClient` passes method, URL, headers and body on unchanged and asks for no redirects. A 302 is
      returned as a response with status 302, also from a localhost server through the real `fetch`, and its target is not
      requested. A rejecting `send`, a body that fails halfway and a body of `MAX_RESPONSE_BYTES` + 1 bytes
      give `network`; a body of exactly `MAX_RESPONSE_BYTES` is a response. An answer, or a body, that does not come within
      `timeoutMs` gives `timeout`. It never rejects.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits at the spec gate.
- **Done:** `src/adapters/enable-banking/SPEC.md`: source paths and fallbacks of the account details in §Consent, A42, A43
  and A46 completed, X41 to X43 rewritten with the real field names, X44 and X45 new, `MAX_RESPONSE_BYTES` exported, open
  questions brought in line with the facts. `src/consent-command/SPEC.md`: one open question settled, one line in Out of
  scope. Commit: "T072: hand-off spec".
- **Next step:** the owner approves or rejects the spec; then the plan phase.
- **Failing checks:** none known; no checks were run, as only Markdown changed.
- **Files changed:** `src/adapters/enable-banking/SPEC.md`, `src/consent-command/SPEC.md`,
  `docs/tasks/T072-adapter-account-details-signer.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Risk is `security`: the task handles the signing key, personal account details and network access. [U]
- `allow_deps: false`: `node:crypto` and an injected `fetch` are enough. [L]
- The fact this task had to wait for, `enable_banking.api.session_account_fields`, is [V] (checked 2026-12-24).

Settled in the spec phase (2026-12-24), from that fact. The first three were chosen in the interview:
- `matchKey` comes from `identification_hash` only. Without a usable one it is null, and the user of the app links that
  account by hand. `identification_hashes` is not read: a wrong suggestion is worse than none.
- `name` comes from `details`, then `product`, else null. The holder's name is never read.
- `numberEnd` comes from `account_id.iban`, then from `account_id.other` with the scheme `BBAN` only, else null.
- A source that is present but not usable also falls through to the next one. Chosen by the spec-writer. [L]
- `MAX_RESPONSE_BYTES` is exported so that tests can use it, and counts bytes after decompression. Chosen by the
  spec-writer. [L]
- Not split: 5 acceptance criteria. No new config option, fact or ADR.
