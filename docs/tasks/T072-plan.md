# Plan: T072 Enable Banking adapter: account details, signer and HTTP client

Spec: `src/adapters/enable-banking/SPEC.md` § Signer and HTTP client, § Consent "Account details", A42 to A46, X41 to X45.
The approved tests and `tests/helpers/` are frozen. All paths below without a folder are in `src/adapters/enable-banking/`.
The three stubs to replace are in `index.ts`. No new dependency, config option or fact.

## Steps (at most 7)
1. Account details: new `details.ts`, `types.ts`, `adapter.ts`. Done when `pnpm typecheck` passes and
   `eb.account-details.test.ts`, `eb.consent.test.ts` and `eb.amendment.io.test.ts` pass completely.
   - `details.ts` exports one pure function from an entry of `accounts` (`unknown`) to `{ name, numberEnd, matchKey }`. It
     reads only through `get` and `str` of `json.ts`, which already handle a path object that is not an object. The
     lengths (40, 4, 8 to 64, 512) are named constants with a comment that they are technical limits.
   - `name`: for `details`, then `product`: remove `/[\p{C}\p{Zl}\p{Zp}]/gu`, trim, cut to 40 with `Array.from` (code points,
     not UTF-16 units); an empty result goes on to the next source. Never read the entry's own `name`.
   - `numberEnd`: for `account_id.iban`, then `account_id.other.identification` only when `scheme_name === "BBAN"`: remove
     `/\s+/g`, test `/^[A-Za-z0-9]{8,64}$/`, return the last 4. Never read `all_account_ids`.
   - `matchKey`: `identification_hash` with a length of 1 to 512, unchanged. Never read `identification_hashes`.
   - `types.ts`: the three keys of `SessionAccount` become required, and the two comment lines about the stub go away.
   - `adapter.ts`: `readSession` collects `SessionAccount[]` and adds the details after the `uid` and `currency` checks,
     which do not change.
2. Signer: new `signer.ts`, `index.ts`. Done when `eb.signer.test.ts` passes completely.
   - Split at the first `\n`, drop one `\r` before it, test the id with `/^[A-Za-z0-9-]{1,128}$/`. Trim the rest; it must start
     with `-----BEGIN ` and hold that text once (`lastIndexOf` is 0).
   - `createPrivateKey` inside `try`; drop the caught error unread (`catch {`), without `cause`. Then require
     `asymmetricKeyType === "rsa"` and `modulusLength >= 2048`. The type check matters: an `rsa-pss` key is read without an
     error, but it is not an RS256 key.
   - The signer is `{ keyId, sign }`. The `KeyObject` stays in the closure and is never a property. `sign` is `async`, uses
     `node:crypto` `sign("sha256", …)` with `RSA_PKCS1_PADDING` named, and returns a plain `Uint8Array`.
   - `index.ts` re-exports `createSigner` and loses that stub.
3. HTTP client: new `http-client.ts`, `index.ts`. Done when `eb.http-client.test.ts` and `eb.boundaries.test.ts` pass
   completely.
   - Write the parameter as `send: typeof globalThis.fetch` in the signature itself. A27 allows only that form, so a type
     alias for it fails.
   - One `try` around everything, so that a `send` that throws at once also gives `network`. One `AbortController` and one
     `setTimeout` per request; its callback sets a flag and aborts, and `finally` clears it.
   - Only the flag decides `timeout`, for a failure and for a body that is complete too late. The name of an error is never
     looked at.
   - Read `response.body` with a reader and count `byteLength`. Above `MAX_RESPONSE_BYTES`: cancel the reader without waiting
     for it, ignore a failing cancel, and return `network`. A null body is `""`.
   - Decode the joined bytes once with `TextDecoder`, so that a split character is safe. Headers:
     `Object.fromEntries(response.headers)`; `fetch` already gives lower-case names.
   - `index.ts` re-exports `createHttpClient` and `MAX_RESPONSE_BYTES` (16_777_216), loses the last stubs, the type import they
     needed and the word "stubs" in its header comment.
4. Whole project: no new files, only fixes in the files above. Done when every part of `pnpm check` is green, apart from the
   sandbox failures named in Risks.
   - Check by reading: no log call or error in the three new files holds a value, the full number is in no returned object,
     and no comment or code has a real-looking key.

## Files to touch
- `src/adapters/enable-banking/details.ts` (new): the three account details.
- `src/adapters/enable-banking/signer.ts` (new): `createSigner`.
- `src/adapters/enable-banking/http-client.ts` (new): `createHttpClient`, `MAX_RESPONSE_BYTES`.
- `src/adapters/enable-banking/adapter.ts`: `readSession` adds the details.
- `src/adapters/enable-banking/types.ts`: three required keys.
- `src/adapters/enable-banking/index.ts`: plain exports instead of the stubs.
- `docs/tasks/T072-adapter-account-details-signer.md` (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] A42 the three details of each account, by the rules of § Consent, and an answer that stays `ok`: met by step 1, checked
      by `eb.account-details.test.ts` (X41 to X45), `eb.consent.test.ts` (X27) and `eb.amendment.io.test.ts` (X37)
- [ ] A43 no detail in a log entry or an error, and only the allowed parts in the session: met by step 1, checked by
      `eb.account-details.test.ts`
- [ ] A44 `createSigner` accepts PKCS#8 and PKCS#1 with both line ends and signs RS256: met by step 2, checked by
      `eb.signer.test.ts`
- [ ] A45 `invalid-credentials` for each refused text, and no part of the PEM in any output: met by step 2, checked by
      `eb.signer.test.ts`
- [ ] A46 `createHttpClient` passes the request on, follows no redirect, limits size and time, never rejects: met by step 3,
      checked by `eb.http-client.test.ts`
- [ ] A27 (existing) imports, no disk access, no global `fetch`, also for the three new files: met by steps 1 to 3, checked by
      `eb.boundaries.test.ts`

## Risks
- Security: the key text and the full account number exist in memory as JavaScript strings, which cannot be cleared. The SPEC
  does not ask for it. Mitigation: neither is kept in a returned object, an error or a log entry.
- Security: an error of `createPrivateKey` could describe the input. Mitigation: it is dropped unread in step 2.
- A `send` that ignores the abort signal and never settles would keep the client waiting. The SPEC gives the time limit to the
  signal only, and the real `fetch` follows it, also for a body that stalls [V] (own run with a server on localhost, Node
  26.13.1, 2026-12-24).
- `redirect: "manual"` gives the real status 302, the `location` header and the body in Node 26.13.1 [V] (same run). The SPEC
  has this as [L] in § Open questions; this task does not change the SPEC.
- A body above the limit gives `network`, and the adapter repeats a GET after `network`. So an answer that is too large is
  downloaded up to `maxRetries + 1` times. This follows from the SPEC and is not changed here.
- `request_timeout_ms` has no upper limit in the config schema. A timer in Node cannot be longer than 2^31 − 1 ms and fires
  after 1 ms above that [V] (own run, 2026-12-24), so such a value (about 25 days) would give `timeout` for every request. Not handled here.
- Sandbox only: 9 tests of B11 and B14 in `src/actual-sync` fail in the full run (own run, 2026-12-24); `docs/STATUS.md` says
  that they pass outside it, not re-run there [U]. Report them by name, and do not change that module.

## Open questions
Both come from the tests phase. No approved test covers them, and neither blocks a step.
- May a `name` end in a space when the cut to 40 falls just after one? Recommended: yes, build it as the SPEC says (trim, then
  cut). The space cannot harm the display.
- Is text after the last line of the PEM refused? Recommended: no, build it as the SPEC says. `createPrivateKey` reads such a
  text without an error [V] (own run, 2026-12-24), so the text is ignored, and only a second `-----BEGIN ` is refused.

## Check commands
- `pnpm check:fast` after each step. It stays red until step 3, because the stubs fail their tests.
- `pnpm exec vitest run src/adapters/enable-banking` for this module only, in about a second. `pnpm test -- <folder>` runs the
  whole suite, so do not use it for that. Baseline before step 1: 129 of 494 tests fail (58 account details, 34 signer, 34 HTTP
  client, 2 consent, 1 amendment).
- `pnpm check` before `/end-session`; in the sandbox its parts one by one, as separate commands started at the same time:
  `typecheck`, `lint`, `format:check`, `test`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`, and
  `test:tools` as three commands: `node --test` with `tests/public-check/`, `tests/hooks/` and `tests/runner/`.
