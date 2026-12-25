# Plan: T074 Consent command: give a first consent

Source: `src/consent-command/SPEC.md` § Arguments, § Stored document ("Change" and its details), § Start of a command,
§ Give and renew, § Linking, § Ending sessions, § Output, § Messages, § Exit codes and § Imports and disk; ADR 0020.
Approved tests, frozen: the `give.*.test.ts` files and `consent-command.exports.test.ts` in `src/consent-command/`,
`src/secret-refs/secret-refs.boundaries.test.ts` and `tests/helpers/consent-give.ts`.

State at plan time [V] (local run, 2026-12-25): 248 tests in `src/consent-command` and the SR1 file fail, because
`runConsentCommand` is a stub that throws. `types.ts` is complete, and `pnpm typecheck` passes.

## Steps (at most 7)
1. Texts, constants and arguments: `output.ts`, `limits.ts`, `arguments.ts` (all new, in `src/consent-command/`). Done when
   `pnpm typecheck` and `pnpm lint` pass; steps 2 and 5 test them.
   - `output.ts` holds every fixed text and line form of § Output and § Messages that T074 can print, so no other file
     builds a line. Also: a writer that adds the prefix and ignores an exception (as `safeWriter` in
     `src/push-command/output.ts`; that module may not be imported), the adapter's log line, and the lines of § Status.
   - Error text: the `kind`, plus the status for `client-error` and `server-error` only. Never the `code` of a
     `client-error`: it comes from the response body.
   - Time: `Intl.DateTimeFormat` with a fixed locale, `sync.timezone`, `hourCycle: "h23"` and `formatToParts`, as in
     `src/ingest/schedule.ts`. The seconds are cut, not rounded.
   - Status lines take the document, the configured account ids and `now`. Entries whose instant is not after `now` are not
     counted or shown, and of `mayBeOpen` the latest instant is shown, not the last one in the list.
   - `limits.ts`: the technical constants of § Config options that T074 uses.
   - `arguments.ts`: usage error, not built yet, or `give` with a bank id. Every valid form of `status` and `revoke` is
     "not built yet". The bank rule (not empty, no `-` first) is the same for `give` and `revoke`.
2. Start of the command: `start.ts`, `command.ts` (new), `index.ts`. Done when `give.refusals.test.ts` passes except "give
   goes on" in CC24, and the SR1 test and `consent-command.exports.test.ts` pass.
   - `start.ts` does steps 1 to 8 of § Start in that order, and returns either the lines of the refusal or what `give` needs:
     bank id, `aspsp`, redirect URL, end, configured account ids, time zone, options, signer and the open store. It is the
     only file that imports `src/secret-refs`.
   - Find the bank with `find` on `id` and `adapter`. The types allow a missing `aspsp` or `enable_banking`, which
     `loadConfig` rules out: narrow them with the refusal for the bank, without a non-null assertion.
   - `psd2.consent.max_days`: find it with `allFacts(...).find(...)`, not `getFact`, which throws. No fact or
     `unknown-value` is `unknown`. Then check `unit === "days"` itself, because `asInteger` also accepts `minutes` and
     `fetches_per_day` [V] (`src/facts/lookup.ts`). Read `now()` once, after all facts.
   - Overwrite the store key with zeros in a `finally` that also covers wrong credentials, which are found before
     `openStore`.
   - After `openStore`, a refusal or an exception in steps 7 and 8 closes the store too.
   - `command.ts` has `runConsentCommand`: it makes the two writers, calls the start, then `give`, and closes the store in a
     `finally`. An exception from `close()` is ignored, so it cannot change the exit code. The outer `catch` gives 1 with
     `unexpected error`; only the start can reach it. `index.ts` becomes re-exports only, without the `eslint-disable`.
3. Reading and changing the document: `stored-changes.ts` (new). Done when `pnpm typecheck` and `pnpm lint` pass; step 5
   tests it.
   - `load`: the checked document, or `storage` or `stored-invalid`. Step 7 of § Start uses it too.
   - `change(edit)`: at most 3 tries of load, check, `now()`, drop expired entries, `edit`, check the result with
     `checkStored`, save. Only `revision-conflict` is tried again. `edit` can answer `conflict`, which ends at once.
   - Put `try`/`catch` around the calls of the store only. An exception from `now()` must go through: it is not `storage`.
   - `edit` functions build new values. Removing from `mayBeOpen` removes one entry with that instant, not all of them.
     An entry that is already gone is not an error.
4. Pasted text and linking: `paste.ts`, `linking.ts` (new). Done when `pnpm typecheck` and `pnpm lint` pass; step 5 tests
   them.
   - `paste.ts` is pure. The bank's address: length of the text, then `URL`, protocol, user name and password, then length
     of `href`. The pasted text: trim, then the four rules in order, with `getAll` for `state` and `code` and `has` for
     `error`. It gives the code or the name of the rule, never a part of the text.
   - `linking.ts` takes the session's accounts, the configured ids and an `ask` that already treats a stop as null. Accounts
     keep their place in the adapter's list as their number. Leave out a repeated uid first, then other currencies.
   - Print the two counts before the check of the session's end and before the first question. `n` starts again with the full
     list. Zero links gives `not-linked` without the overview.
   - No suggestion and no confirmation with `yes`: those belong to the renewal.
5. `give` itself: `give.ts` (new). Done when `give.examples`, `give.paste`, `give.linking`, `give.sessions` and `give.output`
   pass, and `give.changes` for CC25.
   - Steps 1 to 9 and 11 of § Give and renew, one small function for each part. The adapter gets `io.now`, `io.sleep`, the
     signer, a log that writes to `err`, and `io.http` in a wrapper that sets "a request was sent" before each call.
   - `ask` is wrapped once: `stopped()` before and after it, and true counts as null. `stopped()` is also read before and
     after the change of step 4. A stop after that change removes the entry again and sends nothing.
   - Random bytes go through one function that throws on another length. Draw the consent id once in step 8, before
     `change`, not once per try.
   - Step 5: only `rate-limited`, `consent-expired`, `state-mismatch` and `client-error` from 400 to 499 remove the entry.
   - Step 6: when the save fails, call `revokeSession` with the id from memory before anything else is stored. `ok` and
     `consent-expired` count as ended, and then one change removes the entry. Otherwise the line about a session that may be
     open follows, with the instant of the entry and not that of the session.
   - Step 8: `conflict` when `current` is not null or the new session is not in `toEnd`.
   - Step 9: for each entry in order, read `now()`. An expired one is dropped by a change without a request; the others get
     one `revokeSession`, and a change when it has ended. A failed change is reported as `not saved`.
   - Step 11: load again, print the status lines, then on stderr the line that nothing was changed, unless step 8 succeeded.
     A document that cannot be read is reported once, not in both steps 9 and 11.
   - Exit code 0 only when step 8 succeeded, the last load worked and no entry of `toEnd` that has not expired is left.
6. Exceptions: `give.ts`. Done when `give.changes.test.ts` and `give.properties.test.ts` pass.
   - One small record of the run says: was a request sent, the instant of the entry of step 4 while it is in the store, was
     the new session saved by step 6, and was step 9 started.
   - One `catch` around the whole `give`. No request sent: 1. Otherwise 2. Both print `unexpected error` and nothing of the
     exception.
   - Entry in the store: it stays, and the line about a session that may be open is printed.
   - Session saved and step 9 not started: run step 9 once. An exception in it is ignored, because one was reported already.
     This path must not call `stopped()` or `ask`, which may be what threw. No summary follows.
7. Full check: no further files. Done when every part of `pnpm check` passes, except the sandbox-only failures in Risks.
   - Format only the module: `pnpm exec biome format --write src/consent-command`.
   - `git diff --name-only` against the start of the session shows no test, helper, fixture, SPEC, `package.json` or
     other module.

## Files to touch
- `src/consent-command/output.ts` (new): texts, line forms, times, status lines and the safe writers.
- `src/consent-command/limits.ts` (new): technical constants.
- `src/consent-command/arguments.ts` (new): the forms of the arguments.
- `src/consent-command/start.ts` (new): § Start of a command; the only importer of `src/secret-refs`.
- `src/consent-command/stored-changes.ts` (new): load and change.
- `src/consent-command/paste.ts` (new): checks of the bank's address and the pasted text.
- `src/consent-command/linking.ts` (new): questions and overview.
- `src/consent-command/give.ts` (new): the steps of `give`, ending sessions and exceptions.
- `src/consent-command/command.ts` (new): `runConsentCommand`.
- `src/consent-command/index.ts`: a re-export in place of the stub.
- `docs/tasks/T074-consent-give-first.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `types.ts`, `stored-document.ts`, `read-bank-consent.ts` and `aggregator-options.ts` of the module, every other
module, `data/`, `eslint.config.mjs`, `package.json`, every test, fixture, helper and SPEC.

## Acceptance criteria
- [ ] CC1 (T074's part) Exports, imports, no new dependency: met by step 2, checked by `consent-command.exports.test.ts`,
      `src/secret-refs/secret-refs.boundaries.test.ts` and `git diff --name-only` in step 7.
- [ ] CC2 Refusals of § Start and their order: met by steps 1 and 2, checked by `give.refusals.test.ts`.
- [ ] CC4 First `give`, request bodies, `state` and ids: met by step 5, checked by `give.examples.test.ts`.
- [ ] CC5 The start, the bank's address and the pasted text: met by steps 4 and 5, checked by `give.paste.test.ts`.
- [ ] CC6 Linking: met by steps 4 and 5, checked by `give.linking.test.ts`.
- [ ] CC9 `mayBeOpen` after each error of the exchange: met by step 5, checked by `give.sessions.test.ts`.
- [ ] CC10 Failed saves, null and stop signals: met by step 5, checked by `give.sessions.test.ts`.
- [ ] CC14 No marker in output or files, and the forms of the lines: met by steps 1 and 5, checked by `give.output.test.ts`
      and by the helper after every run.
- [ ] CC21 (T074's part) G1, G5, G6 and G8 to G12: met by step 5, checked by `give.examples.test.ts`; the mark in fixtures
      by `pnpm fixtures:check`.
- [ ] CC24 What is not built yet: met by steps 1, 2 and 5, checked by `give.refusals.test.ts`.
- [ ] CC25 Changes and conflicts: met by steps 3 and 5, checked by `give.changes.test.ts`.
- [ ] CC26 Never rejects; exceptions: met by step 6, checked by `give.changes.test.ts`.
- [ ] The invariants of "The command" for sequences of `give`: met by steps 5 and 6, checked by `give.properties.test.ts`.

## Risks
- Security, a session that nobody can end: the order of saves and requests is the point of ADR 0020. The helper checks around
  every question and request that the store covers every open session [V] (`tests/helpers/consent-give.ts`).
- Security, secrets in output: only `output.ts` builds lines, from ids, counts, kinds, rules and times. Prompts are the only
  place for names and number ends. No caught exception is read or passed on.
- Not covered by a test: that the key is overwritten with zeros, also after wrong credentials, and the wait for a locked
  file. The implementer and both reviewers check this by reading.
- An exception from `now()` in the change of step 6 leaves the new session open. The plan follows § Exit codes: the entry
  stays and the user is told, without a request to end the session. A real clock does not throw [L].
- When the session was ended in step 6 but the entry cannot be removed, the summary still says that a session may be open.
  That is too careful, never too little; the entry goes when its time has passed.
- The lint rule on imports refuses `../adapters/enable-banking/index.js`, which the module rules allow [V]
  (`eslint.config.mjs`). Each file that needs it has the same one-line exception as `types.ts`.
- The export test refuses `process.`, `console.`, `fetch(` and `globalThis` in module code, and every `node:` import [V].
  `Buffer` is a global and is used for base64url and hex.
- Size: nine new files in one session. They are small, and steps 1 to 4 do not depend on `give`. At the soft context limit,
  hand off after a finished step.
- Sandbox only: `format:check` can stop on a placeholder file, and B11 and B14 in `src/actual-sync` fail [V]
  (`docs/STATUS.md`). PE5 in `src/push-command` can fail under load; run it again on its own [L].

## Open questions
The three SPEC-QUESTION lines of the task file. None blocks the work; each is built as recommended unless the plan gate says
otherwise [U].
- When the `DELETE` of step 6 fails, is `ending a session failed: <kind>` written too? Recommended: yes, before the line
  about a session that may be open. The tests accept both.
- Does an exception from `http` during `POST /auth` give 1 or 2? Recommended: 2, because a request may have been sent. The
  wrapper of step 5 gives this. Not tested.
- How is an account in another currency with the uid of an earlier one counted? Recommended: only as without an id, because
  it is left out first. Not tested.

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/consent-command src/secret-refs` for these modules only. Until
  step 6 is done, the tests of later steps still fail.
- `pnpm check` before `/end-session`; in the sandbox its parts one by one: `typecheck`, `lint`,
  `pnpm exec biome ci src/consent-command`, `test`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`,
  `public:check`.
