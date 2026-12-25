# Plan: T077 Consent command: status and revoke

Source: `src/consent-command/SPEC.md` § Start of a command, § Linking ("Details of a changed link"), § Ending sessions, § Status,
§ Revoke, § Output, § Exit codes, each with its "Details (T077)"; ADR 0020. The approved tests are frozen: every `*.test.ts` in
`src/consent-command/` and `tests/helpers/consent-give.ts`.

State at plan time [V] (local run, 2026-12-26): 185 of 629 tests in `src/consent-command` fail, in 10 files. Types and lint pass.
The adapter, the store, the config and the public API need no change. `now()` and `stopped()` are counted by some tests, so the
places where they are read below matter.

## Steps (at most 7)
1. The three rules of a changed link: `linking.ts`. Done when `give.renew.linking.test.ts` and `give.renew.examples.test.ts` (G16, G17)
   pass, and `give.linking.test.ts` still does.
   - `sortAccounts` also returns `delivered`: every account left after a repeated uid is removed, other currencies included.
     `askForLinks` passes it on to `confirm` and `changedLines`.
   - For a configured account with a link before and now, the line "is linked to another account than before" comes when:
     rule 1, both keys are not null and differ; rule 2, the key is null now, was not null, and an account in `delivered` other
     than the linked one has the earlier key; rule 3, the key was null, is not null now, and an earlier link of another account
     in `accountIds` had it.
   - Nothing else of the overview, the order of the lines or the suggestions changes.
2. Move what every command shares out of `give.ts`, without a change of behaviour: new `bank-run.ts`; `give.ts`, `output.ts`. Done when
   no test that passed before this step fails.
   - `BankRun` has the bank id, its configured accounts, the time zone, the `BankDocument`, `now`, `out`, `err`, and a mutable
     `progress`: `begun` (a request was given to `http`, or a change was saved), `failed` (a line about a failure was written) and
     `unreadable`. `begun` must be shared by all banks of one run, the other two are per bank.
   - Move there: `change`, `loadOrReport` (reports once per bank), `endAtAggregator`, `endSessions`, and a function that writes the
     lines of § Status and says whether a session is still to be ended. Also the creation of the adapter, whose `http` wrapper
     sets `begun` before the call, and whose log goes to `callLine`.
   - `endSessions` takes the `toEnd` list as an argument, and an adapter that can be null: without one, an entry that is still
     open is left alone, and an expired one is dropped as today. It still returns whether a session was ended with a request.
   - `give` keeps its own `noted`, `saved`, `ending`, exit code and handling of exceptions. Its order of saves and requests does
     not change.
3. `status`: `arguments.ts`, new `start-steps.ts`, `start.ts`, `command.ts`, `stored-changes.ts`, `stored-document.ts`, `output.ts`,
   new `status.ts`. Done when `status.test.ts` passes, and `give.refusals.test.ts` fails only in the two CC24 tests.
   - `parseArguments` gives a kind for each command: `give`, `status` (with `check`), `revoke`, `forget`. `revoke` and
     `status --check` stay refused until steps 4 to 6. Only `give` looks at `interactive`.
   - `start-steps.ts` gets the steps that commands share, taken from `start.ts`: the config; the banks on this route with the
     adapter's settings; `loadFacts` with `aggregatorOptions`; and secrets with `openStore`. The last one takes a function that
     reads what the command needs between the store key and `openStore` (`give` and `revoke`: the signer; the others: nothing).
     So the order of step 5 holds for all, and the key is still filled with zeros in one `finally`.
   - One function there reads `credentials_ref` as text and calls `createSigner`, and gives the kind of the error. The start
     turns it into `formatSecretError` or `credentialsLine`; `status --check` uses the kind itself. All use of
     `src/secret-refs` stays in this file, apart from a type import in `output.ts`.
   - `start.ts` has one start per command, each with exactly the steps of its row in "Details (T077)". Every one closes the store
     after a refusal and after an exception. No start but that of `give` reads `now()`.
   - `isEmpty(document)` tells whether nothing is stored; an expired entry counts as stored. A function around `bankIds()` turns
     an exception into the kind `storage`.
   - `status.ts`: `no bank uses the aggregator` when there is none; then per bank in config order load, `now()`, lines; then the ids
     of `bankIds()` that are not a bank on this route. An unreadable document gives its line on `err`, and for such an id also the
     line `stored, but not in the config`. A failing `bankIds()` gives `store: <kind>`. Each of these failures gives 2.
   - `command.ts` makes the shared `begun` and catches for the new commands: `unexpected error`, then 2 when `begun`, else 1.
     The store is closed in every case. `give` still handles its own exceptions.
4. `status --check`: `status.ts`, `start.ts`, `output.ts`. Done when `status-check.test.ts` passes.
   - Its start keeps the opened secrets and the adapter's options. Without a bank on this route it reads no facts, and does the
     same as `status`.
   - Per bank, in this order: load; `now()`, to judge whether it needs a request (usable, or a live entry in `toEnd`); `stopped()`,
     once per bank, and once true it stays so for the later banks. The `now()` must come before `stopped()`: a test depends on it.
   - Stopped: no credentials, request or change for this bank or a later one. The first of them that needs a request gives
     `stopped by a signal`, once, and exit code 2. The status lines still follow.
   - Needs a request: read the signer here and not earlier. When that fails, write `check failed: <kind>` once, and go straight to
     the lines, from the document already loaded. `failedLine` must accept the kinds of a secret error and `invalid-credentials`.
   - Otherwise `endSessions` with the loaded `toEnd` (adapter null when no request is needed), and load again. When that document
     has a usable consent and there is an adapter, call `sessionStatus` once. Then the lines, and last the `checked` line.
   - The time in `checked, active until` is the one of the answer. `active: false` and `consent-expired` give `checked, not active`
     without a failure; any other error gives `check failed: <kind>`. Nothing here changes `current`.
   - Exit code 0 only when nothing failed and no shown document has a live entry in `toEnd`.
5. `revoke <bank>`: new `revoke.ts`, `start.ts`, `arguments.ts`, `command.ts`, `output.ts`. Done when `revoke.test.ts` passes.
   - The document of the start is empty: `nothing is stored`, 0, no change.
   - Else one change on the newest document: `current` null, and `{ sessionId, validUntil }` of its session at the end of `toEnd`,
     also when it has expired. Build the entry from these two fields only: the check on read refuses other keys.
   - When that change is saved: load, `endSessions`. When it fails: no request at all. In both cases load again and write the
     lines of § Status. Do not read `stopped()` after the start.
   - Exit code 0 only when nothing failed and no live entry is left in `toEnd`; entries of `mayBeOpen` do not count.
6. `revoke --forget <bank>`: `revoke.ts`, `start.ts`, `stored-changes.ts`, `stored-document.ts`, `arguments.ts`, `output.ts`. Done when all
   tests of `src/consent-command` pass, the property test too.
   - Start: an id that is not a bank on this route needs the form of an id in step 3, and must be in `bankIds()` in step 7, before
     its document is loaded. A `stored-invalid` document is let through as "not valid"; `storage` is a refusal.
   - `BankDocument` gets `replace()`: at most `MAX_CHANGE_TRIES` times load, `now()`, save the empty document with the loaded
     revision. It gives the replaced document (null when it was not valid) and that `now`. For this the internal read has to
     give the revision of an invalid document too; `load` and `change` still give `stored-invalid` for it.
   - Lines only after the save: for an invalid document first its line on `err`, then `removed from the store`, then the count and
     the latest end over `current`, `toEnd` and `mayBeOpen` when the count is above 0. No status lines, no request.
   - Remove the refusal of what is not built from `arguments.ts`, `start.ts` and `output.ts`, also from comments: a test searches the
     files for that wording.
7. Comments and full check: the files above. Done when every part of `pnpm check` passes, except the sandbox-only failures in Risks.
   - Correct the comments that name only `give` or only T074 and T075 as source, and the one about the only file that reads secrets.
   - Format only the changed files: `pnpm exec biome format --write <files>`.
   - `git diff --name-only` for the session shows no test, helper, SPEC, `data/`, `package.json` or other module.

## Files to touch
- `src/consent-command/linking.ts`: rules 2 and 3 of a changed link
- `src/consent-command/bank-run.ts` (new): one bank during a command; changes, loading, ending sessions, status lines
- `src/consent-command/give.ts`: uses `bank-run.ts`; no new behaviour
- `src/consent-command/arguments.ts`: a kind for each command
- `src/consent-command/start-steps.ts` (new): the shared steps of § Start, and all reading of secrets
- `src/consent-command/start.ts`: one start per command
- `src/consent-command/status.ts` (new): `status` and `status --check`
- `src/consent-command/revoke.ts` (new): `revoke` and `revoke --forget`
- `src/consent-command/command.ts`: chooses the command, and handles exceptions of the new ones
- `src/consent-command/stored-changes.ts`: `replace()`, the list of stored ids
- `src/consent-command/stored-document.ts`: export of the empty document, `isEmpty`; the check does not change
- `src/consent-command/output.ts`: the new lines of § Output; one line removed

## Acceptance criteria
- [ ] CC8 (amended) The three rules of a changed link: met by step 1, checked by `give.renew.linking.test.ts`
- [ ] CC15 `status`: met by step 3, checked by `status.test.ts`
- [ ] CC16 `status --check`: met by steps 2 and 4, checked by `status-check.test.ts`
- [ ] CC17 `revoke`: met by steps 2 and 5, checked by `revoke.test.ts`
- [ ] CC18 `revoke --forget`: met by step 6, checked by `revoke.forget.test.ts`
- [ ] CC21 (T077's part) G16 and G17: met by step 1, checked by `give.renew.examples.test.ts`; S1 to S6: steps 3 and 4,
      `status.test.ts` and `status-check.test.ts`; R1 to R5: steps 5 and 6, `revoke.test.ts` and `revoke.forget.test.ts`; the marker of
      fixtures: `pnpm fixtures:check`
- [ ] CC24 (amended) Nothing is refused as not built: met by steps 3 to 6, checked by `give.refusals.test.ts`
- [ ] CC25 (T077's part) `current` is null at the last answer: the code already does this [V] (the test passes at plan time); step 2 must
      keep it, checked by `give.renew.concurrent.test.ts`
- [ ] CC29 Refusals of the new commands: met by steps 3 to 6, checked by `other.refusals.test.ts`
- [ ] CC30 Output and exceptions: met by steps 3 to 6, checked by `other.output.test.ts`
- [ ] SPEC § Invariants, "The command": met by steps 1 to 6, checked by `give.properties.test.ts`

## Risks
- Step 2 moves code that keeps sessions from being forgotten. It is a separate step without new behaviour, and the tests of `give`
  must pass directly after it. Commit it on its own.
- A session is lost in `revoke`: `current` and `toEnd` change in the same save, and the first request comes after it. The test helper
  checks around every request that the store covers every open session. [V] (read from the helper)
- `--forget` removes ids of sessions that may still be open. This is the approved behaviour (ADR 0020); the count tells the user. [V]
- A secret on a line: new lines hold only ids from the config or the store, counts, times and kinds. Never write the `status` text
  of the aggregator's answer, or the code of a `client-error`.
- An exit code of 1 after something was changed: `begun` is set by every saved change, also in `replace()`, and before every request.
- Ending an old session may end the one in use too [?] (fact `enable_banking.api.session_end_effect`). So `--check` ends first and
  asks after it.
- The task touches 12 files, 4 of them new. Steps 3 and 4 are the largest; a session that reaches its context limit can hand off
  after any step, because each one leaves types and lint passing.
- B11 and B14 (9 tests in `src/actual-sync`) fail inside the AI sandbox only [V] (`docs/STATUS.md`). Any other failure counts.

## Open questions
None

## Check commands
- During a step: `pnpm test src/consent-command/<file>`; all of the module: `pnpm test src/consent-command` (about 2 s at plan time, and
  longer once the property test runs to its end: about 9 s for that test in the tests phase)
- pnpm check:fast after each step; pnpm check before /end-session. After steps 1 to 5 the tests of the later steps still fail, as
  listed there
