# Plan: T073 Consent command: stored consent, aggregator options and reading for an import

Source: `src/consent-command/SPEC.md` § Stored document, § Start of a command (the table and "Details (T073)"), § Reading
for an import, § Imports and disk, and § Invariants (T073). Approved tests, frozen: the six test files in
`src/consent-command/`, `tests/helpers/consent-command.ts` and the two files in `fixtures/consent-command/`.

State at plan time [V] (local run, 2026-12-25): 109 of the 114 tests in `src/consent-command` fail, because both functions
in `src/consent-command/index.ts` are stubs that throw. `src/consent-command/types.ts` is complete.

## Steps (at most 7)
1. Options: `src/consent-command/aggregator-options.ts` (new), `src/consent-command/index.ts`. Done when
   `aggregator-options.test.ts` and `aggregator-options.properties.test.ts` pass.
   - Read one fact with an internal function that takes the key and a parser of its form. The parser gives the option, or
     null when the form is wrong. The function gives the option, or the error with the full id and nothing else.
   - Find the fact with `allFacts(facts).find(...)`. No match gives `fact-unknown`. `getFact` throws for a missing id, so do
     not use it. Then `asText`: `unknown-value` gives `fact-unknown`, `unit-mismatch` gives `fact-invalid`.
   - Read the six facts in the order of the table and return at the first error.
   - Base URL: take the text before the first `\s`. It is valid when `URL.canParse` accepts it, the protocol is `https:` and
     the text equals the URL's `origin`.
   - Issuer and audience: `^\S+$`. Lifetime: `^[1-9][0-9]*$`, then `Math.min(Number(text), JWT_LIFETIME_SECONDS)`. A text
     with very many digits becomes `Infinity`, and the smaller value is still 3600.
   - Codes: split at one space, test each part with `^[A-Z][A-Z0-9_]*$`, and refuse a repeat by the size of a `Set`.
   - `JWT_LIFETIME_SECONDS` (3600) is a named technical constant from the SPEC, not a fact. Do not export it from `index.ts`.
   - In `index.ts`, replace this stub with a re-export.
2. Check on read: `src/consent-command/stored-document.ts` (new). Done when `pnpm typecheck` and `pnpm lint` pass; step 3
   tests it.
   - The internal type `StoredConsent` as in the SPEC, and one function that takes the stored `revision` and `document` and
     gives a `StoredConsent`, or null when it is not valid. Revision 0 gives the empty document. The test is on the revision,
     never on `document === null`, because a saved `null` is not valid.
   - "Exactly these keys, each with a valid value" is one generic function with a table of checks typed by the keys of the
     form, like `hasShape` in `src/ingest/shape.ts`. Write it here: the module may not import `src/ingest`. Count
     `Object.keys` and test each key with `Object.hasOwn`, so a key named `__proto__` counts as one more key.
   - Instant: a text whose `Date` is valid and whose `toISOString()` equals it. Test for an invalid `Date` first, because
     `toISOString()` throws for one.
   - `current.id` has the form `^[0-9a-f]{32}$`. Account ids, session ids and uids are texts that are not empty. `matchKey`
     is null or any text, also an empty one.
   - After the form: `links` is not empty; account ids and uids each occur once in `links`; session ids occur once over
     `current` and `toEnd` together. A repeat in `mayBeOpen` is valid.
   - Give yes or no only: no reason, no message and no part of the document. Do not add "Change" (T074).
3. Reading: `src/consent-command/read-bank-consent.ts` (new), `src/consent-command/index.ts`. Done when
   `read-bank-consent.test.ts`, `stored-document.test.ts`, `read-bank-consent.properties.test.ts` and
   `consent-command.exports.test.ts` pass.
   - An `async` function that awaits `consents.get(bankId)` once, without `try`/`catch`, so the `RangeError` for a wrong
     bank id reaches the caller as a rejection.
   - Any error of `get` gives `{ kind: "storage" }`, built anew. Null from step 2 gives `{ kind: "stored-invalid" }`.
   - `current` null gives `consent` null and no links. Otherwise put the uids in a `Map` by account id (never a plain object,
     because an id can be `__proto__`), and go through `new Set(accountIds)`, which keeps the first place of each id.
   - Build the consent from `id` and `validUntil`, and each link from `accountId` and `uid`, field by field. No spread of a
     stored object, so a session id or match key cannot come along.
   - In `index.ts`, replace the last stub with a re-export. Remove the imports the stubs needed and both `eslint-disable`
     lines. The file then holds only re-exports of the two functions and `BankConsent`.
4. Full check: no further files. Done when every part of `pnpm check` passes, except the sandbox-only failures in Risks.
   - Format only the module: `pnpm exec biome format --write src/consent-command`.
   - Confirm with `git diff --name-only` that no test, fixture, helper, SPEC or `package.json` changed.

## Files to touch
- `src/consent-command/aggregator-options.ts` (new): `aggregatorOptions` and the forms of the six facts.
- `src/consent-command/stored-document.ts` (new): the type `StoredConsent` and the check on read; internal.
- `src/consent-command/read-bank-consent.ts` (new): `readBankConsent`.
- `src/consent-command/index.ts`: re-exports in place of the stubs.
- `docs/tasks/T073-consent-stored-options-read.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/consent-command/types.ts` (done in the tests phase), `src/store`, `src/config`, `src/facts`,
`src/secret-refs`, `src/adapters`, `src/ingest`, `data/`, `eslint.config.mjs`, `package.json`, every test, fixture, helper
and SPEC.

## Acceptance criteria
- [ ] CC1 (T073's part) Exports, imports and no new dependency: met by steps 1 and 3, checked by
      `src/consent-command/consent-command.exports.test.ts`, `pnpm typecheck`, and for `package.json` by
      `git diff --name-only` in step 4.
- [ ] CC3 The options, the lifetime and each wrong form: met by step 1, checked by
      `src/consent-command/aggregator-options.test.ts`.
- [ ] CC13 The consent and links, a revoke, `stored-invalid`, `storage`, and no session id or match key: met by steps 2 and 3,
      checked by `src/consent-command/read-bank-consent.test.ts` and `src/consent-command/stored-document.test.ts`.
- [ ] CC21 (T073's part) O1 to O8: met by step 1, checked by `src/consent-command/aggregator-options.test.ts`. I1 to I10: met
      by step 3, checked by `src/consent-command/read-bank-consent.test.ts`. The mark in fixtures: `pnpm fixtures:check`.
- [ ] CC22 Unknown, missing and wrong-unit facts, and the first of two: met by step 1, checked by
      `src/consent-command/aggregator-options.test.ts`.
- [ ] CC23 Links, details of the check, `close()`, `RangeError` and unchanged rows: met by steps 2 and 3, checked by
      `src/consent-command/read-bank-consent.test.ts` and `src/consent-command/stored-document.test.ts`.
- [ ] The invariants of T073: met by steps 1 to 3, checked by
      `src/consent-command/aggregator-options.properties.test.ts` and
      `src/consent-command/read-bank-consent.properties.test.ts`.

## Risks
- Security, a session id in a result: the document holds secret session ids. Results are built field by field, errors have
  only `kind`, and nothing is logged or thrown with a part of the document. A test puts markers in session ids and match
  keys [V] (`read-bank-consent.test.ts`).
- Security, where signed requests go: the base URL comes from the facts file. Equality with the URL's `origin` refuses a
  user name, a path, a query and another protocol. It does not say which host is right; that rests on the fact, which is
  [V] in `data/facts.json`.
- `readBankConsent` must read no clock. A test shows this only by its result for expired consents, so the implementer and
  the reviewer check it by reading: the only `Date` is made from a stored text.
- The lint rule on imports refuses `../adapters/enable-banking/index.js`, which the module rules allow [V]
  (`eslint.config.mjs`). `aggregator-options.ts` needs the type `EbOptions` and so the same one-line exception as
  `types.ts`. `read-bank-consent.ts` can do without it by using `BankConsent["links"]`.
- The export test refuses `process.`, `console.`, `fetch(` and `globalThis` in module code, and any import but the module's
  own files and the six index files [V] (`consent-command.exports.test.ts`). zod is a package, so the check is by hand.
- The check of exact keys then exists in `src/ingest` and here. Sharing it needs a new export of another module, which is
  outside this task [U: decision].
- T074 builds "Change" on `stored-document.ts`. Its type and function are exported inside the module for that, but nothing
  is added now that only T074 needs.
- Sandbox only: `format:check` stops on a placeholder file, which also stops `pnpm check` [V] (tests phase of T073), and
  tests of B11 and B14 in `src/actual-sync` fail [V] (`docs/STATUS.md`). Run the parts of `pnpm check` on their own, report
  each result, and stage files by name. PE5 in `src/push-command` can fail under load; run it again on its own [L].

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/consent-command` for this module only. Between steps 1 and 3
  the tests of `readBankConsent` still fail on its stub.
- `pnpm check` before `/end-session`; in the sandbox its parts one by one, independent ones at the same time: `typecheck`,
  `lint`, `pnpm exec biome ci src/consent-command`, `test`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`,
  `public:check`.
