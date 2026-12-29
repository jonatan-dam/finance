---
id: T155
title: "Consent command: stored access and refresh for the SB1 route"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#functions-for-a-run
allow_deps: false
depends_on: [T134, T135, T154]
paths: []
created: 2026-12-29
source: roadmap G10
---
## Goal
Build the first code task of `src/consent-command/SPEC.md` § Login on the SB1 route (T134): SL1 to SL6, and SL12 for this part. Afterwards the module can read the stored document of an SB1 bank, get a new access token
with the stored refresh token without losing a new one, and make the options of the login from facts and config. `readBankConsent` then gives the end of the access of an SB1 bank too, which the alert command (not built yet) needs to warn before a new login.
It builds on the adapter (T135), the settings in the config (T154) and the table of consents in the store.

In scope:
- `readSb1Consent`, `refreshSb1Access` and `sb1LoginOptions` with their four types, exported from `src/consent-command/index.ts`, as § Functions for a run, § Reading for a run and for the alerts, § Getting an access token and
  § Options of the login say.
- The document `StoredAccess`: its check on read, its changes, and what counts as empty (§ Stored document of an SB1 bank).
- `readBankConsent` for a document of either route, with its signature unchanged.
- The existing rules and the approved test that the table § Existing rules and tests that change gives to "Stored access": the lists of exports and imports (§ Public API, CC1), and § Reading for an import, CC13 and CC23.
- The property tests of § Invariants of this section that are about reading and refreshing, with two processes that take turns.

Not in this task:
- Any change to a command, its lines or its exit codes: `give` and `revoke` still refuse an SB1 bank, and `status` does not show it (T156, and a later task for `give`).
- Any change to `src/store`, `src/alerts`, `src/import-command` or the adapter. There is no migration.
- The list of accounts, balances and transactions of the API, which are still a draft.
- Any call to the real API, also not to try something out.

## Acceptance criteria (copied from the approved SPEC section)
The names V1 to V6, P1 to P9, F1 to F15, `A` and the setups are those of § Synthetic examples of this section; "Check on read" is in § Stored document of an SB1 bank.
Points that the rules left open are settled in § Details of the stored access (T155).

- [ ] SL1 **Document.** The document `A` is read by `readSb1Consent` and `readBankConsent`. Each change of it that breaks one rule of "Check on read" gives
      `stored-invalid` from both: each key missing, one more key in each object, a wrong type, `route` `"SB1"`, an id of 31 digits, an empty token, one with
      a space and one of 8193 characters, no links, an account id or account key twice, an instant without milliseconds, and `refreshing` with `current`
      null. A token of 8192 characters is valid.
- [ ] SL2 **Reading.** V1 to V6 give the stated results. No call changes a row, and no result holds a refresh token, a match key or a claim. For `Bank-A` both
      functions reject with `RangeError`. With the clock of the machine after `validUntil`, V2 and V3 give the same.
- [ ] SL3 **Options.** `sb1LoginOptions` gives P1 to P9. For each of the first eight facts, "unknown" and a missing fact give `fact-unknown` and a wrong unit
      gives `fact-invalid`, each with the full id. With two failing facts the first in the order of the table is reported. No error holds a part of a value.
- [ ] SL4 **Refresh.** F1 to F3 give the stated document and result. At the moment of the request the stored document has the claim and still the token that
      is sent; when the function resolves it has the new token and no claim. Exactly one request is sent, and the access token is in no stored document.
- [ ] SL5 **Failures.** F4 to F9 and F12 give the stated result, document and number of requests. A document that is not valid gives `stored-invalid`, and a
      closed store `storage`, without a request. `JSON.stringify` and `util.inspect` of every result and error hold no token. Random bytes of another length,
      for either of the two calls, make the promise reject without a save or a request. When `login` throws, the promise rejects and the stored document is `A`
      with the claim.
- [ ] SL6 **In between.** F10, F11 and F13 to F15 give the stated result and document, with two open stores that take turns. When the save after a grant
      fails four times and then succeeds, the result is the access token. When a process ends after the claim, another one gets `busy`, and once the claim has
      run out it sends a request with the stored token.
- [ ] SL12 **Secrecy and wiring**, the part of T155. With markers as tokens, client id and secret, claim, account keys, match keys and texts from the bank, no
      result, error or log entry of the adapter holds one, except that `accessToken()` gives the access token and `readSb1Consent` the account keys. No file in
      the store directory holds one as UTF-8, checked after each of F1 to F15. The module's index file exports only the names of § Public API and of
      § Functions for a run, and the module imports only what § Imports and disk allows. Every example above passes as a test, and fixtures carry
      `"_synthetic": true` where they have a place for it.
- [ ] CC1 (as amended by T155) The exports are exactly `runConsentCommand`, `readBankConsent`, `aggregatorOptions`, `readSb1Consent`, `refreshSb1Access`,
      `sb1LoginOptions` and the types `ConsentCommandIo`, `BankConsent`, `Sb1Consent`, `Sb1Access`, `Sb1AccessError` and `Sb1AccessDeps`.
      `src/adapters/sb1/index.ts` is a seventh index file that every file but `main.ts` may import. `package.json` has no new dependency.
- [ ] CC13 and CC23 (as amended by T155) hold unchanged for a document without its own key `route`; their approved tests stay as they are and pass.
- [ ] The property tests of § Invariants of this section, all but the one about `status`, `revoke` and `revoke --forget`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** four commits:
  - `T155: move the parts that both routes use to their own files` (step 1; the same 198 tests failed before and after it, and no other)
  - `T155: stored access of the SB1 route, its check and the two functions that read it` (steps 2 and 3)
  - `T155: options of the SB1 login from facts and config` (step 4)
  - `T155: get an access token with one refresh, and export the three functions` (step 5)
- No approved test, helper, fixture, SPEC or `types.ts` changed since the tests phase, and `package.json` is as on `main`.
- **Next step:** the review and the security pass of the branch.
- **Failing checks:** all 897 tests of `src/consent-command` pass. `pnpm check` was run as its nine parts, not as one command. `pnpm test`: 9 of 16164 tests fail, all of them B11 and
  B14 of `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md`). `pnpm typecheck`, `lint`, `format:check`, `test:tools`, `test:golden`, `fixtures:check`,
  `secrets:scan` and `public:check` pass. `format:check` prints a message about an unreadable `.mcp.json`, a placeholder of the sandbox that is not in the repository.
- **Files changed in the implement phase**, in `src/consent-command/`: `aggregator-options.ts`, `change-document.ts`, `document-shape.ts`, `fact-options.ts`, `give.ts`, `index.ts`, `limits.ts`,
  `random-text.ts`, `read-bank-consent.ts`, `read-sb1-consent.ts`, `sb1-options.ts`, `sb1-refresh.ts`, `stored-access.ts`, `stored-changes.ts`, `stored-document.ts`; also this file and `docs/STATUS.md`.
- SPEC-QUESTION: What does `refreshSb1Access` give when the newest document in step 4 is a valid, not empty one of the other route? It may not be changed, so the end of a
  grant cannot be noted. Recommended: `conflict` at once, without a save or a wait. The tests require only that no access token is given and that the document stays as it is.

## Decisions and assumptions (with labels)
- The section is approved and gives this task SL1 to SL6 and SL12, so it has 7 criteria. The spec phase changes only the places that the table there names for "Stored access". [V] (read in `src/consent-command/SPEC.md`)
- ADR 0024 is proposed, not accepted. This task builds what the approved section says, as earlier tasks did for ADR 0022, and changes no accepted ADR. The refresh token is kept in the sealed document per bank that
  ADR 0020 and ADR 0011 describe, so no new place, key or file for secrets is made. [U]
- No checked fact is needed to build it: the tests use synthetic facts and invented tokens. While one of the first eight facts of § Options of the login is unknown, `sb1LoginOptions` refuses, and nothing is sent. [V] (read there)
- `src/consent-command/CLAUDE.md` already allows the import of `src/adapters/sb1/index.ts` once a task builds this route. [V] (read there)
- `main.ts` does not change, because its HTTP client serves both adapters. [V] (read in § The commands for an SB1 bank)
- If the name or form of `Sb1Config` in T154 differs from § Functions for a run, the spec phase brings that section in line. [U] It does not differ. [V] (read in `src/config/types.ts`)
- The spec phase also added § Details of the stored access (T155), although the first line here says that only the named places change: the rules left points open that a test needs. It
  changes no rule that was approved. Its choices are the lines below. [U]
- Any own key `route`, whatever its value, makes a document one of this route. So a broken document is never judged by the rules of the other route. [U]
- The commands still judge every document by the rules of the aggregator, so a `StoredAccess` is `stored-invalid` for them until T156. That is their present behaviour, and no
  command can save such a document yet. [L] (read in `src/consent-command/start.ts` and `status.ts`)
- In `refreshSb1Access` an exception from the store gives `storage`, also for a wrong bank id, as in every other change. The two functions that read reject, as `readBankConsent` does. [U]
- When `login` throws after the claim, the claim stays until it has run out: it is unknown whether the bank got the request. [U]
- A grant whose end has already passed is still given out: the bank has just accepted the access, and the next call asks for a new login. [U]
- No approved test but `consent-command.exports.test.ts` changes. Checked by searching the tests for documents with a key `route`, for lists of imports and for users of the module's
  names; not by running them with the new code. `src/import-command` still uses two names of this module only. [L]
- 7 criteria of the section and the amended CC1, CC13 and CC23, so the task is not split. No new fact or ADR is needed. [U]
- The property about two processes counts a claim as cleared once a `give` or `revoke` has been saved: another process may then send for the new login while an earlier request is
  still open, because § The commands for an SB1 bank clears `refreshing` there. [U]
- The tests accept either of the two random texts as the claim and the other one as the new id. [U]
- Plan phase: the recommended answer to the SPEC-QUESTION above is used, `conflict` at once after a grant or a refusal; after any other error the result stays `refresh-failed`. [U]
- Plan phase: when the save after `consent-expired` fails, the result is the one of the row that was judged last, and `consent-expired` when no document could be judged. No approved
  test covers this. [U]
- Plan phase: the loop of a change, the checks of a document's form and the reading of a fact are moved to files that both routes use, without a change in behaviour. The commands keep
  the check of the aggregator's document. [U]
- Implement phase: both recommended answers of the plan are built as written. `isAfter` stays in `stored-changes.ts`, where the commands import it, and the rule for the order of links is in
  `read-bank-consent.ts`. No other deviation from the plan. [U]

## Follow-ups
Two places where the code and `src/consent-command/SPEC.md` § Login on the SB1 route differ. Each is a spec chore that brings the SPEC in line with the code; neither changes code.

Follow-up task: SPEC of the consent command: `refreshSb1Access` gives `conflict` without a save when the newest document is one of the other route
(`sb1-refresh.ts`, after a grant and after a refusal). § Getting an access token and § Details of the stored access say that this result comes from a saved change.

Follow-up task: SPEC of the consent command: when the save after `consent-expired` fails, the result is that of the row judged last, which can be `conflict`, and
`consent-expired` when no document could be judged. § Getting an access token, step 5, does not state this rule.

## Before first use
- The six facts `sb1.personal_client.api.authorize_url`, `.token_url`, `.client_authentication`, `.login_scope`, `.bank_parameter` and `.grant_refused_codes` are still [?] and hold up every login and refresh. Each is checked
  with `pnpm task facts <fact-id>`.
