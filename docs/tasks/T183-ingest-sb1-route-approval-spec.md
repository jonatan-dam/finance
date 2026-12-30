---
id: T183
title: "Ingest: route for the SB1 adapter, approve the draft (spec)"
module: ingest
type: spec-only
risk: security
spec: src/ingest/SPEC.md#sb1-route
allow_deps: false
depends_on: [T180, T181, T182]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Turn § Draft: SB1 route in `src/ingest/SPEC.md` into a section that can be approved and built. It says how an import run uses a bank on the SB1 route: `createSb1Route` makes a `BankRoute` from the reader and the
parsers of `src/adapters/sb1`. T181 left the draft without approval, and § Out of scope there has this task as a follow-up line. Roadmap G10 needs it, because a bank with the adapter `sb1` cannot be imported without
a route. No code.

In scope:
- Each rule of the draft is checked against the code that now exists (`createSb1Reader`, `parseTransactions`, `parseBalance` and `checkBank` of the adapter; `refreshSb1Access` and `readSb1Consent` of the consent
  command; `runImport` and § Incomplete answer of this module), against the facts `sb1.personal_client.*`, and against ADR 0019 and ADR 0024. It is changed where it does not fit. The word "draft" then goes, here and in
  `src/ingest/CLAUDE.md`. The anchor `sb1-route` stays.
- The access token: when it is asked for, how long it is used, what one refusal and a second refusal by the bank give, and when the route stops for the rest of the run.
- Each error of the access and each `Sb1ReadError` as a `RouteError`, with whether a new login is needed and when it is tried again.
- The consent id: a refresh can give another one, and the stored `expiredConsent` must never block a valid access.
- The quota (fact `sb1.personal_client.api.request_limits`), the daily limit and the pause after a rate limit, and which `overlap_days` the route needs.
- What is stored, what is shown, and how `leftOut` and `incomplete` follow from the adapter.
- The proposed criteria SX1 to SX12 with their invariants and the examples RX1 to RX8: checked, changed where needed, and made the acceptance criteria of T184, at most 12.
- The approved tests that T184 may change, named one by one with their file.
- What follows from the section in § Config options, § Out of scope, `src/ingest/CLAUDE.md`, the table "Which failures need a new login" in `src/consent-command/SPEC.md`, and the lines of `src/adapters/sb1/SPEC.md`
  and `src/import-command/SPEC.md` that call the route a draft.

Not in this task:
- Code and tests.
- § Incomplete answer (PA1 to PA12), the due rule, the order of a run, and the form of the stored fetch state.
- The import command. § Notes for the import command stays as notes for T185, corrected where a rule changes.
- The balance check on this route, credit cards and the runbook, which keep their own follow-up lines.
- Any change to the adapter, to the functions of the consent command, or to what ADR 0019 or ADR 0024 decides.

## Acceptance criteria (copied from the approved SPEC section)
From `src/ingest/SPEC.md` § SB1 route, which has the full rules, the tables and the examples RX1 to RX9. They are built by T184; this task has no code.

- [ ] SX1 **Wiring.** Two links with one account id or one account key, and an `overlapDays` of −1, 1.5 or `NaN`, throw `RangeError` with a message that holds none of the values. `index.ts` also
      exports the function `createSb1Route` and the types `Sb1RouteAccess`, `Sb1RouteAccessError` and `Sb1RouteError`, with the signatures in "Types of the SB1 route", and no other new name.
      The boundary test of D18 passes without a change to its source checks.
- [ ] SX2 **Overlap.** The cases of RX1 give a route or `overlap-too-short` with the named `needed`. A route has `rules` equal to `ingestRules(profile, ingest)`.
- [ ] SX3 **Request.** `fetchAccount` calls the reader once, with the token, the link of the account and the window, and gives exactly `{ window, pages }` and the body. The result holds neither the
      account id nor the account key. Without a link both parts are `failed` with `invalid-response`, and with `consentId` null `consent-expired`; neither `access` nor the reader is called.
- [ ] SX4 **When a token is asked for.** Making the route, `parseTransactions` and `parseBalance` never call `access`. Several accounts in a row share one call. At `accessTokenUntil` exactly and
      after it the next account gets a new token; one millisecond before it does not. An invalid `accessTokenUntil` and a `now()` that throws give a new token for each account. A token that
      has ended when it arrives is still used for the request that it was asked for.
- [ ] SX5 **Refused token.** Each case of RX2 gives the named result, with the named calls of `access` and of the reader, for the account and for the next one.
- [ ] SX6 **Consent id.** The first call of `access` has `consentId`, and each later one the id of the access that was given last.
- [ ] SX7 **No access.** Each error of the table "Errors of `access`", and one that rejects or throws, gives the named error for both parts, for the first token and for the one after a refusal; an
      `accessToken()` that throws does the same as an `access` that throws. The reader is not called after it. For every later account of the route both parts have the same error, without a call of
      `access` or of the reader.
- [ ] SX8 **Errors of the reader.** Each `Sb1ReadError` gives the named error for its part, and the other part is kept. After `rate-limited` in one part or in both, later accounts get `rate-limited`
      with the remembered seconds for both parts, and nothing is called. After each error in a row "goes on", the next account is asked for with the same token. `fetchAccount` never rejects.
- [ ] SX9 **Parsing.** The answers of RX3 give the named results. `batch` equals the adapter's, an error is the kind alone, and the keys are `batch` and `leftOut`, with `incomplete` only when
      there is a reason. The same holds for an account without a link, with `consentId` null and after the route has stopped.
- [ ] SX10 **Secrecy.** With markers as access token, account key and consent id, in every text of an answer, and in an error that `access`, the reader or `now` throws: no error of `fetchAccount` or of
      the parsers, no message, and no `JSON.stringify` or `util.inspect` (with `showHidden` and unlimited depth) of the route holds one. Nothing is written to `console`.
- [ ] SX11 **Access in a run.** RX4 to RX7 and RX9 give the named outcomes and stored states. No outcome holds a token, an account key, a consent id or a marker from an answer, and no stored state and no
      stored raw response holds a token or an account key.
- [ ] SX12 **Answers in a run, examples and invariants.** RX8 gives the named outcomes and `importedTo`. Every example passes as a test, property tests check the invariants below, and every fixture
      carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** § SB1 route in `src/ingest/SPEC.md` is no longer a draft: types, overlap, access token, errors, consent id, quota, SX1 to SX12, RX1 to RX9 and the approved tests that T184 may
  change. The lines about it in the other SPECs and in `src/ingest/CLAUDE.md` follow. Commit: "T183: hand-off spec".
- **Next step:** the spec gate; after the merge T184 (code), and T185 (spec of the import command).
- **Failing checks:** `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync`, known to fail in the AI sandbox only; the other 18620 pass. `pnpm format:check` was not run on the root, where the
  sandbox puts placeholder files; the same check passes on `src`, `docs`, `data`, `config`, `tests` and `scripts`. Types, lint, `test:tools`, `fixtures:check`, `secrets:scan` and `public:check` pass.
- **Files changed:** `src/ingest/SPEC.md`, `src/ingest/CLAUDE.md`, `src/adapters/sb1/SPEC.md`, `src/consent-command/SPEC.md`, `src/import-command/SPEC.md`, `src/config/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The draft of T181 is the starting point. What the check does not find wrong stays as it is, so that the design is not made twice. [U]
- The draft has 12 proposed criteria, the most that one task may have. If the check needs one more, two of them are joined or the section is split, never a rule left without a criterion. [U]
- The draft refuses a bank whose `overlap_days` is below its match window, and does not only warn, because bookings would be left out for good. Recommended: keep it. [U]
- A refused access token gives `failed` and not `consent-expired`, because the second would block a valid access until a new login. Recommended: keep it. [U]
- Whether automatic calls without the user are allowed is unknown [?] (fact `sb1.personal_client.api.request_limits`). It does not hold up the spec; it is a check by hand before the first use. [U]
- The facts `sb1.personal_client.api.login_scope` and `sb1.personal_client.api.row_limit` are unknown [?]. The route gets a reader and an access function from its caller, so the spec does not wait for them. [L]
- The risk is security, because the section handles the access token and what may be stored or shown. The rules for amounts hold too. [U]
- If a needed rule contradicts an accepted ADR, the task stops with an `OWNER:` line and does not change the ADR. [U]
- No new dependency is needed. [L]

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- The design of T181 fits the code of the adapter, the consent command and the run. What did not fit is changed: the causes of `conflict` (a refresh of another process that gives a new id is one too), when
  `stored-invalid` is tried again (after the login, because no consent can be read before it), and what an `account-not-listed` that stays means (perhaps another key, as the adapter's SPEC says). [V] (read in the code)
- Filled in where the design was silent: a balance that is refused in the second answer, or beside a `rate-limited`; a second try for each account; an `accessToken()` that throws; and a leftover
  of a bank whose overlap is too short, which waits. The examples RX1 and RX2 have more cases, and RX9 (a rate limit in a run) is new. [U]
- It stays one task: 12 criteria, the most that one task may have, and all are about one function. [U]
- `expiredConsent`: the same id never becomes valid again, so it blocks no valid access as long as the consent command says `consent-expired` only of an access that has ended. In two rare cases it can
  be wrong (a clock that jumps during a run; a refresh held up past its claim while the document cannot be judged). Accepted and written down: the route cannot tell, and a login solves it. [U]
- Kept from the design: the overlap that refuses a bank, `failed` for a refused token, one stop for the whole bank, one daily limit and one pause for all routes, and `busy` that can cost one sync time. [U]
- `src/config/SPEC.md` and the outcome lines in the consent command's SPEC get a pointer to the new rules; no rule there changes. [U]
- No new fact. Whether the quota is counted for each client is [?] and belongs to `sb1.personal_client.api.request_limits`; only an advice depends on it. No ADR is changed or needed. [U]

## Before first use
- By the user of the app, outside this repository: read in the agreement for the API whether automatic calls without the user are allowed. Only the rule is reported.
- By the user of the app, outside this repository: in the developer portal or at the first calls, check whether a 429 has a `retry-after` header and whether the token address has a quota of its own. Only the rule is
  reported.
- By the user of the app, outside this repository: find out whether the quota is counted for each client. Only the rule is reported.
