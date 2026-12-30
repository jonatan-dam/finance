---
id: T184
title: "Ingest: route for the SB1 adapter"
module: ingest
type: feature
risk: security
spec: src/ingest/SPEC.md#sb1-route
allow_deps: false
depends_on: [T180, T182, T183]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build the section on the SB1 route in `src/ingest/SPEC.md`, as T183 approves it. Afterwards `createSb1Route` gives a `BankRoute` with which `runImport` fetches, stores and imports the accounts of a bank with the
adapter `sb1`. It asks for an access token only when a request is about to be sent, and it says when an answer is not complete (§ Incomplete answer, T182). It uses the reader (T177) and the parsers (T180) of
`src/adapters/sb1`. No command makes this route yet: the import command is specified by T185.

In scope:
- `createSb1Route` with its types, exported from `src/ingest/index.ts`.
- The criteria and synthetic examples of the section, and a test for each of its invariants.
- The approved tests that the section names as changing, and no other.
- The lines of the SPEC that say that this part is not built yet.

Not in this task:
- Any change to the aggregator route, the due rule, the order of a run, the import of a stored response, or the form of the stored fetch state.
- Any change to the adapter or the consent command. `src/ingest` does not import the consent command: the access token comes in as a function.
- The import command, the balance check on this route, credit cards and the runbook.

## Acceptance criteria (copied from the approved SPEC section)
From `src/ingest/SPEC.md` § SB1 route, § Acceptance criteria of the SB1 route. The rules, the tables, the examples RX1 to RX9, the invariants and the approved tests that change (D23, D28 and F42) are in the same
section. SX7 is more precise than in T183.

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
      `accessToken()` that throws does the same as an `access` that throws. The reader is not called after it. For every later account that has a link both parts have the same error, without a call of
      `access` or of the reader; one without a link still gets `invalid-response`.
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
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** § SB1 route of `src/ingest/SPEC.md` was compared with the code and fits. SX7, "Stopped" and RX5 are more precise, the lines that said "not built yet" are changed, and SX1 to SX12 are copied here. Commit:
  "T184: hand-off spec".
- **Next step:** the spec gate, then the tests phase: SX1 to SX12, RX1 to RX9, a property test for each invariant, and the changes to the lists of D23, D28 and F42.
- **Failing checks:** `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync`, known to fail in the AI sandbox only; the other 18620 pass. `pnpm format:check` was not run on the root, where the sandbox puts
  placeholder files; the same check passes on `src`, `docs`, `data`, `config`, `tests` and `scripts`. Types, lint, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` pass.
- **Files changed:** `src/ingest/SPEC.md`, `src/adapters/sb1/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- It builds only what T183 approves. When that spec differs from this Goal, the spec holds. [U]
- The tests use stand-ins for the reader and for the access function, the real parsers of the adapter, and a real store in a temporary directory. No request is sent, and every token, id and answer is invented. [U]
- The unknown facts `sb1.personal_client.api.login_scope` and `sb1.personal_client.api.row_limit` do not hold up the code, because their values reach the route only through its caller. [L]
- `src/ingest/CLAUDE.md` already allows the import of `src/adapters/sb1/index.ts`. [V] (read on 2026-12-30)
- The risk is security, because the route holds the access token during a run. The rules for amounts hold too. [U]
- No new dependency is needed. [L]

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- The section was compared with the code of the reader, the parsers and `checkBank`, of `refreshSb1Access` and `readSb1Consent`, and of the run, the due rule and the pause. It fits, and no rule in it
  changes. [V] (read on 2026-12-30) That the types compile together was not tried, because this role may not change code; the tests phase tries it. [L]
- SX7 and "Stopped" said that every later account gets the remembered error, but step 1 of § Fetching an account gives `invalid-response` first to an account without a link. The wording now follows step 1. A
  run never asks the route for such an account, so only a direct test sees the difference. [U]
- RX5 now says that `access` gives the id `c2` in its second run; the shared setup would have given `c1`. The result is the same. [U]
- 12 criteria, the most that one task may have, and all are about one function, so no split. [U]
- The approved tests that change are the three lists that the section names (D23, D28 and F42). No other test lists the names that `src/ingest/index.ts` exports. [V] (searched on 2026-12-30)
- The later phases may not write a SPEC, so the lines in the SPECs of `src/ingest` and `src/adapters/sb1` already say "built by T184". They are true once this task is merged; `src/ingest/CLAUDE.md` already said
  so. [U]
- No new fact, config option or ADR. The checks by hand about the bank's API are under "Before first use" in the task file of T183; this task adds none. [U]
