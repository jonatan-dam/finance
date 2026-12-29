# Plan: T155 Consent command: stored access and refresh for the SB1 route

Source: `src/consent-command/SPEC.md` § Login on the SB1 route, from § Functions for a run to § Details of the stored access (T155), and
SL1 to SL6 and SL12 there. Approved tests, frozen: the seven `sb1*.test.ts` files and `consent-command.exports.test.ts` in
`src/consent-command/`, with `tests/helpers/consent-sb1.ts` and `fixtures/consent-command/sb1.json`.

State at plan time [V] (local run, 2026-12-29): in `src/consent-command`, 198 tests in 6 files fail on the stubs and 699 pass.
`pnpm typecheck` and `pnpm lint` pass. The four types in `types.ts` are complete.

## Steps (at most 7)
1. Shared parts, without a change in behaviour: `document-shape.ts` (new), `stored-document.ts`, `change-document.ts` (new), `stored-changes.ts`,
   `random-text.ts` (new), `give.ts`. Done when `pnpm typecheck` passes and the same 198 tests fail as before, no other.
   - `document-shape.ts` takes from `stored-document.ts`: `Check`, `hasShape`, `isListOf`, `isFilledText`, `isTextOrNull`, `isConsentId`,
     `isInstant` and `isUnique`. Their code does not change.
   - `change-document.ts` takes the reading, saving and the loop of at most `MAX_CHANGE_TRIES` from `bankDocument`:
     `changeDocument(consents, bankId, now, check, edit)`. `check(record)` gives the newest document as the caller sees it, or null for
     `stored-invalid`. `edit(newest, now)` gives `{ save, value }`; with `save` null nothing is saved and `value` is the result. The errors are
     only `storage`, `stored-invalid` and `conflict` (three times a `revision-conflict`).
   - The order of each try stays: load, check, `now()` once, edit, check of the result with revision + 1, save. `now()` and `edit` stay outside
     every `try`, so that their exceptions are passed on; an exception of the store is `storage`.
   - `bankDocument.change` calls it and keeps its signature and `dropExpired`. `load` and `replace` use the same read and save functions.
   - `random-text.ts` takes `randomText` from `give.ts`, with `Pick<ConsentCommandIo, "randomBytes">` as its first parameter.
2. The document: `stored-access.ts` (new), `limits.ts`. Done when `pnpm typecheck` passes; the tests of it need step 3.
   - The type `StoredAccess`, `EMPTY_ACCESS`, and `checkAccess(document)`: exact keys at every level, `route` is `"sb1"`, ids and claims with
     `isConsentId`, tokens of 1 to `MAX_REFRESH_TOKEN_LENGTH` (8192) characters from `!` to `~`, `links` not empty with unique account ids and
     account keys, and `refreshing` null when `current` is null.
   - `readStored(record)` gives the kind and the document, or null when it is not valid. Revision 0 comes first (empty). Then an own key `route`
     (`Object.hasOwn`), whatever its value, leads to `checkAccess`, and everything else to the unchanged `checkStored`.
   - `accessToChange(record)` for step 5: the `StoredAccess`; `EMPTY_ACCESS` for revision 0 and an empty aggregator document (`isEmpty`);
     `"other-route"` for one that is not empty; null when it is not valid.
   - `limits.ts` gets this limit and, for step 5, `REFRESH_CLAIM_MS` (660000), 5 tries and 1000 ms between them, with a comment that they are
     technical constants of the SPEC.
3. Reading: `read-sb1-consent.ts` (new), `read-bank-consent.ts`, `index.ts`. Done when `sb1-document.test.ts`, `sb1-read.test.ts`, the first
   property of "every valid document of either route" and the existing `read-bank-consent*` and `stored-document` tests pass.
   - Both functions call `consents.get` once, outside a `try` (a wrong bank id rejects), then `readStored`. No clock.
   - Results are built field by field. `readBankConsent` gives `links` `[]` for a `StoredAccess`; `readSb1Consent` gives null and `[]` for a
     document of an aggregator bank. The rule for order and repeated ids (a `Map` and a `Set`) is written once and used by both.
4. Options: `fact-options.ts` (new), `aggregator-options.ts`, `sb1-options.ts` (new), `index.ts`. Done when `sb1-options.test.ts` and both
   `aggregator-options` test files pass.
   - `readFact` and `FactError` move to `fact-options.ts` and take the full id. "Not valid" becomes `undefined` instead of null, because null is
     a valid option here (`none`). A second function reads a lifetime: "unknown" first, then the exact unit, then
     `^[1-9][0-9]{0,4}$` on the stored text (`fact.value`). `asInteger` alone would accept the other unit and `010`.
   - The eight facts are read in the order of the table and the first failure is returned. The bank key is looked at after all of them. The last
     two facts turn every failure into false and null.
   - The rule for an address is the one of the adapter: no `?` or `#` in the text, `https:`, no user or password, and `URL.parse(text).href`
     equal to the text. The adapter does not export it and must not change, so it is written again here; a property test compares the two.
5. Refresh: `sb1-refresh.ts` (new), `index.ts`. Done when every test in `src/consent-command` passes.
   - `async`, so that each throw is a rejection. First both texts of 16 random bytes: the claim and the new id. Then the claim with
     `changeDocument` and `accessToChange`: the four checks in the order of the SPEC, each refusal with `save` null.
   - An edit that saves starts from the document without expired entries of `mayBeOpen` and an expired `unlinked`. A claim is never dropped there.
   - `login.refreshTokens` is called once, outside a `try`, with only the token and the end that the saved claim change found.
   - One edit per kind of answer, each judged on the newest document with the same grant, claim and new id, as in the table of step 4 of the
     SPEC. Only the own claim goes. The new id is used exactly when the end of the grant is later than the stored one.
   - After a grant: `storage` and `conflict` of the change are tried again, at most 5 changes with 4 waits, then `not-saved`; `stored-invalid`
     is returned at once. A `conflict` that is the value of an edit is final. After another answer there is one change, whose failure changes no result.
   - The access is built last, from what was saved. `cause` is copied key by key in a `switch` on its kind; `state-mismatch` and `code-refused`
     become `invalid-response` "shape".
   - `index.ts` then has only re-exports, and no stub or type import of its own.
6. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the AI sandbox.
   - Confirm with `git diff 0548005 --stat` that no test, helper, fixture, SPEC or `types.ts` changed, and nothing outside `src/consent-command`
     but the task file and `docs/STATUS.md`.

## Files to touch
All in `src/consent-command/`:
- `document-shape.ts`, `change-document.ts`, `random-text.ts`, `fact-options.ts` (new): parts that both routes use, moved from existing files.
- `stored-access.ts`, `read-sb1-consent.ts`, `sb1-options.ts`, `sb1-refresh.ts` (new): the SB1 route.
- `stored-document.ts`, `stored-changes.ts`, `give.ts`, `aggregator-options.ts`: use the moved parts; no change in behaviour.
- `read-bank-consent.ts`: a document of either route.
- `limits.ts`: the technical constants.
- `index.ts`: re-exports in place of the stubs.

Also `docs/tasks/T155-consent-sb1-stored-access.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `start.ts`, `status.ts`, `revoke.ts`, `main.ts`, `types.ts`, `package.json`, `src/store`, the adapters, `src/import-command`.

## Acceptance criteria
- [ ] SL1 Document: met by steps 2 and 3, checked by `sb1-document.test.ts`.
- [ ] SL2 Reading: met by step 3, checked by `sb1-read.test.ts`.
- [ ] SL3 Options: met by step 4, checked by `sb1-options.test.ts`.
- [ ] SL4 Refresh: met by step 5, checked by `sb1-refresh.examples.test.ts` and `sb1-refresh.test.ts`.
- [ ] SL5 Failures: met by steps 1 and 5, checked by the same two files.
- [ ] SL6 In between: met by steps 1 and 5, checked by the same two files.
- [ ] SL12 Secrecy and wiring, the part of T155: met by steps 3 to 5, checked by `sb1-refresh.examples.test.ts` (markers), `sb1-read.test.ts`,
      `consent-command.exports.test.ts` and `pnpm fixtures:check`.
- [ ] CC1 as amended: met by steps 3 to 5, checked by `consent-command.exports.test.ts`, `sb1.types.test.ts` with `pnpm typecheck`, and
      `git diff main -- package.json`, which must be empty.
- [ ] CC13 and CC23 as amended: met by step 3, checked by `read-bank-consent.test.ts`, `read-bank-consent.properties.test.ts` and
      `stored-document.test.ts`, all unchanged.
- [ ] The property tests of § Invariants of this section, all but the one about `status`, `revoke` and `revoke --forget`: met by steps 3 and 5,
      checked by `sb1.properties.test.ts`.

## Risks
- Security, losing a new refresh token: after a grant the only copy is in memory. Nothing that can throw stands between the answer and the first
  save but `now()`, whose exception the SPEC passes on.
- Security, a token in an error or a log: errors are built only from fixed kinds and the copied `cause`. No `catch` keeps an exception, and no
  message holds a value. The access token exists only inside the closure of `accessToken`.
- Security, an older token coming back: every edit after the request compares the id and the token with those that were sent, on the newest
  document. No result of an earlier try is used again.
- The shared loop of step 1 is also used by `give`, `status --check` and `revoke`. Its order and errors must stay exactly the same; the 699 tests that pass
  now show it before new code is added. If one of them fails, repair the step, never the test.
- The commands keep `checkStored`, so a `StoredAccess` stays `stored-invalid` for them until T156, as the SPEC says. Do not give `readStored` to them.
- The rule for an address stands in two modules. If they drift apart, `createSb1Login` throws. The property in `sb1-options.test.ts` checks it.
- Six of the first eight facts are still [?], so no real refresh is possible yet. This does not hold up the task: all tests use synthetic facts. [V] (read
  in `data/facts.json`)
- ADR 0024 is proposed, not accepted [V]. The task builds what the approved SPEC section says and changes no ADR.
- `isEmpty` for a `StoredAccess` is not built: only the commands of T156 need it, and unused code would stay untested.

## Open questions
- SPEC-QUESTION of the tests phase: what does `refreshSb1Access` give when, in step 4, the newest document is a valid, not empty one of the other
  route? Recommended, and used in this plan: `conflict` at once after a grant or a refusal, without a save or a wait. After any other error the
  result stays `refresh-failed`. No approved test contradicts it. [U]
- After `consent-expired`, a failed save "does not change the result". Which result, when the newest document no longer has the token that was
  sent? Recommended, and used in this plan: the result of the row that was judged last, so `conflict` there, and `consent-expired` when no
  document could be judged. Else a user could be told to log in again while another process holds a valid token. No approved test covers it. [U]

## Check commands
- After each step: `pnpm typecheck` and `pnpm exec vitest run src/consent-command` (about 16 seconds), together in one go. `pnpm test -- <file>`
  runs the whole suite, so use `pnpm exec vitest run <file>` for one file.
- `pnpm check:fast` at the end of steps 1 and 5.
- `pnpm check` before `/end-session`. It stops at `pnpm test` when B11 and B14 fail in the sandbox. Then run the parts after it in parallel,
  in one go, and report each: `pnpm test:tools`, `pnpm test:golden`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check`. Do not
  run them beside `pnpm test`: some of its tests depend on timing.
