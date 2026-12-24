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
- **Phase and state:** tests phase done; waits at the tests gate.
- **Done:** tests and interface stubs. Commit: "T072: hand-off tests". All files are in `src/adapters/enable-banking/`:
  - `eb.account-details.test.ts` (new): A42 and A43, X41 to X45, the exact type of `SessionAccount`, three properties.
  - `eb.signer.test.ts` (new): A44 and A45. All keys are made when the tests run.
  - `eb.http-client.test.ts` (new): A46, with a fake `send`, and with the real `fetch` for servers on localhost only.
  - `eb.consent.test.ts` (changed): X27, and the test of A5 with a full answer, now have the three new keys.
  - `eb.amendment.io.test.ts` (changed): X37 now has the three new keys (null).
  - `eb.boundaries.test.ts` (changed): A27 allows the parameter type `typeof globalThis.fetch` of `createHttpClient`, which
    the SPEC's signature needs. Any other use of the global `fetch` in the module still fails.
- Proof: 236 tests in 6 files pass with the throwaway implementation. Shown to fail: 141 on the stubs, 8 on 68 deliberate
  faults, 0 by the type check only. Not checked (names that existed before): 87.
- **Next step:** the owner approves or rejects the tests; then the plan phase. The implementation makes `name`,
  `numberEnd` and `matchKey` required in `types.ts` and replaces the three stubs in `index.ts` (`MAX_RESPONSE_BYTES` too).
- **Failing checks:** `pnpm test`: 129 tests of this module fail on the stubs, as intended, and 9 of B11 and B14, which
  fail inside the AI sandbox only. Type check, lint of this module, `fixtures:check`, `secrets:scan` and `public:check` pass.
- **Files changed:** the six test files above, `src/adapters/enable-banking/index.ts`,
  `src/adapters/enable-banking/types.ts`, `docs/tasks/T072-adapter-account-details-signer.md`, `docs/STATUS.md`.
- SPEC-QUESTION: may a `name` end in a space when the cut to 40 falls just after one? The SPEC trims before it cuts, so
  yes as written; no test covers it.
- SPEC-QUESTION: is text after the last line of the PEM refused? The SPEC does not say it (only a second `-----BEGIN ` is
  refused); no test covers it.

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

Settled in the tests phase (2026-12-24):
- The three new keys of `SessionAccount` are optional in the stub only, because the type check would fail while
  `adapter.ts` does not fill them. A test compiles the SPEC's type, so it fails until they are required. [L]
- A `send` that rejects with an error named `TimeoutError` or `AbortError` before the time limit gives `network`, as the
  SPEC says that only the time limit gives `timeout`. [L]
- "Show the `keyId` at most" is tested as: no part of the PEM, and no key object or bytes, in `util.inspect`. [L]
- The tests of the time limit use real timers of 30 to 200 ms, because the SPEC does not name the timer. [L]
