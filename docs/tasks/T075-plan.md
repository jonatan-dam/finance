# Plan: T075 Consent command: renew a consent

Source: `src/consent-command/SPEC.md` § Give and renew, § Linking and § Ending sessions, each with its "Details (T075)";
§ Start of a command step 7, § Output, § Exit codes; ADR 0020. The approved tests are frozen: every `*.test.ts` in
`src/consent-command/` and `tests/helpers/consent-give.ts`.

State at plan time [V] (local run, 2026-12-25): 86 of 446 tests in `src/consent-command` fail, in 8 files, because `start.ts`
refuses a stored consent and `give.ts` has no step 10. Types and lint pass. `sessionStatus` of the adapter exists and needs
no change. The public API does not change.

## Steps (at most 7)
1. Let a renewal start, tell the user, and replace the earlier consent: `start.ts`, `stored-document.ts`, `output.ts`, `give.ts`.
   Done when `give.renew.concurrent.test.ts` passes, and the CC27 tests pass except the one that answers with empty texts.
   - `stored-document.ts`: export the type `StoredCurrent`. The check does not change.
   - `output.ts`: remove `hasConsentLine`; add the line of "Telling the user" (§ Output, first row on `out`).
   - `start.ts`: remove the refusal of a stored `current`. `Ready` gets `earlier: StoredCurrent | null` (the `current` loaded in
     step 7, also when it has expired) and `startedAt: Date` (the one `now()` of step 4; do not read the clock again).
     `refusalAfterOpening` now has to give the loaded document or a refusal; keep closing the store after a refusal and after
     an exception. The order stays: load, then `stopped()`.
   - `give.ts`, step 2: after the address has passed `readBankAddress`, and directly before `OPEN_ADDRESS`, write the line
     when `earlier` is not null and `isAfter(earlier.validUntil, startedAt)`.
   - `give.ts`, step 8 (`use`): `conflict` when `newest.current?.id ?? null` differs from `earlier?.id ?? null`, or when the
     new session is not in `newest.toEnd`. Otherwise one change takes the new session out of `toEnd`, adds
     `{ sessionId, validUntil }` of `newest.current` at the end of `toEnd` when there is one, and sets the new `current`. Build
     that entry from the two fields only: the check on read refuses other keys.
   - Do not leave out the session of an expired earlier consent. It goes to `toEnd`, and step 9 drops it without a request.
2. Suggestions and links that change: `linking.ts`, and the call in `give.ts`. Done when `give.renew.linking.test.ts` passes, and
   `give.linking.test.ts` still does.
   - `sortAccounts` also gives what is needed to judge a repeated match key: over the accounts that are left after a repeated
     uid is removed, and before other currencies are.
   - `askForLinks` gets the earlier links (`earlier?.links ?? []`). The suggestion of an account is the configured account of
     the only earlier link with its `matchKey`. There is none when the key is null, when it occurs twice among the delivered
     accounts or among the earlier links, or when that configured account is not in the list of the question. The last rule covers
     both "linked already" and "no longer configured for the bank".
   - Work out the suggestion again for each question, from the list that is left, so it comes back after `n`.
   - Question: an empty answer after trimming takes the suggestion, and asks again without one. The last line is
     `a number links, s skips, empty links <account id>: ` with a suggestion, else as today. The list keeps every account.
   - Overview: go through the configured accounts in config order. For one with an earlier link: no link now gives `changed: <id>
     is not linked any more`, also when the earlier key is null; two keys that are both not null and differ give `changed: <id> is
     linked to another account than before`. These lines come after `not linked: …`.
   - With at least one such line the last line is `yes saves, n starts again: ` and only `yes` saves. Without one only `y` saves.
     Everything but the saving word and `n` asks again. Compare the trimmed text exactly.
   - This file still writes no line: names, number ends and the new texts are in prompts only.
3. Check the new session (step 10 of `give`): `give.ts`, `output.ts`. Done when all tests of `src/consent-command` pass.
   - `endSessions` returns whether `revokeSession` gave `ok` or `consent-expired` for at least one entry. An entry dropped because
     its end has passed does not count; a failed change after the request does not take it away. The `DELETE` of step 6 does not
     count either: it is not part of step 9.
   - In `give`: when step 8 succeeded and step 9 ended a session, call `sessionStatus` once with the id from memory, before the
     summary. `getConsent` therefore returns the new session id, or null, in place of a boolean.
   - Do not read `stopped()` here. Do not retry here: the adapter repeats its own `GET`.
   - `active: false` and the error `consent-expired` give `the new consent is not active; give it again`. Any other error gives
     `check failed: <kind>` through `failedLine`, whose step type gets `"check"`.
   - `summary` gives 0 only when the check found nothing, on top of today's conditions. The check never changes the document.
   - An exception in the check goes to the existing `catch`: `unexpected error`, 2, no summary. `progress.ending` is true by
     then, so step 9 is not run again.
4. Comments and full check: comments in `start.ts`, `give.ts`, `linking.ts` and `output.ts`. Done when every part of
   `pnpm check` passes, except the sandbox-only failures in Risks.
   - Correct the comments that say "for a bank without a consent", "Steps 1 to 9 and 11" and "Until the renewal is built", and
     name T075 where a file names T074 as its only source.
   - Format only the changed files: `pnpm exec biome format --write <files>`.
   - `git diff --name-only` for the session shows no test, helper, SPEC, `data/`, `package.json` or other module.

## Files to touch
- `src/consent-command/start.ts`: no refusal of a stored consent; `earlier` and `startedAt` in `Ready`
- `src/consent-command/stored-document.ts`: export of the type `StoredCurrent`
- `src/consent-command/output.ts`: two new lines, `check failed`, one line removed
- `src/consent-command/linking.ts`: suggestions, `changed:` lines, `yes`
- `src/consent-command/give.ts`: the line before the address, step 8 for a renewal, step 10, exit code

## Acceptance criteria
- [ ] CC7 Suggestions, and what imports read before and after step 8: met by steps 1 and 2, checked by
      `give.renew.linking.test.ts` and `give.renew.examples.test.ts`
- [ ] CC8 A link that changes is saved only after `yes`: met by step 2, checked by `give.renew.linking.test.ts`
- [ ] CC11 Ending the old session, and step 10: met by steps 1 and 3, checked by `give.renew.sessions.test.ts` and
      `give.sessions.test.ts`
- [ ] CC12 Two runs at the same time: met by step 1, checked by `give.renew.concurrent.test.ts`
- [ ] CC21 (T075's part) G2, G3, G4, G7 and G13 to G15: met by steps 1 to 3, checked by `give.renew.examples.test.ts`
- [ ] CC24 (amended) `status` and `revoke` are still refused, a stored consent is not: met by steps 1 and 3, checked by
      `give.refusals.test.ts`
- [ ] CC27 Telling the user: met by step 1 (step 2 for the test with empty answers), checked by `give.renew.examples.test.ts`
- [ ] CC28 Failures of step 6 and of `POST /auth`, and a repeated uid in another currency: the code of T074 should already do
      this [L]; step 1 lets the renewals of these tests start, checked by `give.renew.sessions.test.ts`
- [ ] SPEC § Invariants, "The command", with renewals, and CC14 for the new lines: met by steps 1 to 3, checked by
      `give.properties.test.ts` and `give.output.test.ts`

## Risks
- The earlier consent is lost or its session forgotten: both change in the one save of step 8, on the newest document, and the
  old session is ended only after it. Checked around every question and request by the test helper. [V] (read from the code)
- Ending an old session may end the new one too [?] (fact `enable_banking.api.session_end_effect`). Step 10 reports it; another
  order of a renewal is out of scope (ADR 0020).
- Import history continued with another account's data: a suggestion needs an answer, and a changed link needs `yes`. When one of
  the match keys is null the app cannot tell, and the overview only shows the link. This is the approved rule. [V]
- A secret in a new line: the new lines hold only configured ids and an error kind. The code of a `client-error` is never shown.
- B11 and B14 (9 tests in `src/actual-sync`) fail inside the AI sandbox only, also at plan time [V]. Any other failure counts.
- `pnpm test -- <path>` runs the whole suite [V] (seen at plan time: 305 files). Without `--` the path does filter.
- The property test takes about 5 s once it passes [V] (tests phase); it has its own time limit.

## Open questions
None

## Check commands
- During a step: `pnpm test src/consent-command/<file>`; all of the module: `pnpm test src/consent-command`
- pnpm check:fast after each step; pnpm check before /end-session. After steps 1 and 2 the tests of the later steps still
  fail, as listed there
