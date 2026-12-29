# Plan: T156 Consent command: status and revoke for the SB1 route

Source: `src/consent-command/SPEC.md` § The commands for an SB1 bank and § Details of status and revoke (T156), with SL7 to SL9, SL12 and SL13. Approved tests,
frozen: every `*.test.ts` in `src/consent-command/`, and the helpers in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-29): in `src/consent-command`, 121 tests in the three `sb1-commands*` files fail and 900 pass. `pnpm typecheck` and
`pnpm lint` pass.

## Steps (at most 7)
1. Documents of both routes, and their changes: `stored-access.ts`, `stored-changes.ts`, `sb1-refresh.ts`. Done together with step 2, because the callers of
   `load` change there.
   - `stored-access.ts`: two pure views of a `Stored`. `consentOf` gives the `StoredConsent`, `EMPTY` for an empty `StoredAccess`, else `"other-route"`;
     `accessOf` is the mirror image, taken from `accessToChange`. Also `isEmptyStored(stored)` for either kind, and `consentToChange(record)` beside
     `accessToChange(record)`: `readStored`, then the view, with null for a document that is not valid.
   - `bankDocument`: `load()` gives a `Stored`. `change` uses `consentToChange`, and for `"other-route"` it saves nothing and gives `conflict`, without another try.
     New `changeAccess(edit)` does the same with `accessToChange` and drops expired entries first. `replace` uses `readStored`, so `removed` is a `Stored` or
     null; it still saves `EMPTY`.
   - `dropExpired` for a `StoredAccess` moves from `sb1-refresh.ts` to `stored-changes.ts` (`sb1-refresh.ts` already imports from there). Its code does not change.
   - New edit `stopUsingAccess(newest, now)`: `current`, `refreshing` and `unlinked` become null. The end of `current` goes to the end of `mayBeOpen` only when its
     refresh token is not null and the end is after `now`.
2. Lines, and one bank in a run: `output.ts`, `bank-run.ts`, `give.ts`, `start.ts` (`loadStored` only). Done when `pnpm typecheck` passes, the 900 tests still
   pass, and R12, R13 and R19 pass.
   - `output.ts`: `otherRouteLine`, `accessLastsLine` (the latest of a list of ends), `checkedAfterEndLine`. `statusLines` is split: the part about the consent
     and the accounts is shared, and each kind has its own last lines. `callLine` also takes the log entry of the SB1 adapter.
   - `failedLine` also takes the reasons of this route. `errorText` adds the status for `client-error` and `server-error` as now, and the id for `fact-unknown`
     and `fact-invalid`; for everything else it gives only the kind.
   - `bank-run.ts`: `loadOrReport(run)` keeps its result (a `StoredConsent` or null), and `loadAccessOrReport(run)` is its counterpart; both are one function
     with the view as a parameter. The other-route line has its own flag beside `unreadable`, so each line comes at most once per bank and run, and both set `failed`.
     `summary` in `give.ts` looks at both flags.
   - `loadStored` in `start.ts` takes the view too and refuses with the other-route line, before the stop signal is read.
   - The rule for the stop signal (step 3 of `status --check`) moves from `status.ts` to one helper here, because both routes share it: it reads `stopped()` once
     per bank and writes the line once per run.
3. `revoke` and `revoke --forget`: `start-steps.ts`, `start.ts`, `revoke.ts`. Done when R6 to R19, "SL9 revoke", "SL9 revoke --forget" and "SL13 give for an SB1
   bank" pass.
   - `start-steps.ts`: a function that gives the configured banks of both routes with their accounts, in config order. `readRoute` stays for the aggregator.
   - `findBank` stays as it is for `give`, so `give` still refuses an SB1 bank with the same message. `startRevoke` and `startForget` look among all configured banks.
   - `startRevoke` for an SB1 bank: no facts, `open` instead of `openWithSigner`, then `loadStored` with `accessOf`. `RevokeReady` becomes a union on the route,
     so that options and a signer exist only for the aggregator.
   - `revoke` for an SB1 bank: `nothing is stored` for an empty document of the start, else one `changeAccess` with `stopUsingAccess`, then load and show. No
     request, and no reading of the stop signal.
   - `forget` takes everything from `removed`: for a `StoredConsent` the count as now; for a `StoredAccess` `accessLastsLine` with the entries of `mayBeOpen` and the
     end of a `current` with a refresh token, those after `now` only, and no line when none is left.
4. `status`: `start.ts` (`startStatus`), `status.ts`. Done when T1, T2, T8 to T10, T17, "SL7 plain status" and "CC15 no bank uses the aggregator" (its part
   without `--check`) pass.
   - `startStatus` gives every configured bank in config order, each with its route. Step 4 of § Start stays only for `--check` with an aggregator bank in the config.
   - An SB1 bank gets its lines through `loadAccessOrReport`. `no bank uses the aggregator` comes only when the list is empty.
   - A stored id that is not in the config is loaded as a `Stored` and judged with `isEmptyStored`; its route gives no line.
5. The refresh after the counted end: `sb1-refresh.ts`. Done when the `sb1-refresh*`, `sb1.properties` and `consent-command.exports` tests pass unchanged.
   - The body of `refreshSb1Access` becomes an internal function with one more parameter, which says whether the counted end is looked at. Only the condition on
     `validUntil` in `claimRefresh` depends on it; a refresh token that is null is still `consent-expired`.
   - `refreshSb1Access` calls it with the end looked at, and keeps its signature. `index.ts` does not change.
6. `status --check` for an SB1 bank: `check-sb1.ts` (new), `start-steps.ts`, `start.ts`, `status.ts`. Done when every test in `src/consent-command` passes.
   - `start-steps.ts` stays the only file that reads secrets: beside `readSigner` it gives a reader that takes the text of `credentials_ref` to `createClient`.
   - The setup of the check belongs to the route of the bank, so that no bank can be left out because the options of the other route are missing.
   - `check-sb1.ts` follows the seven steps of § Details of status and revoke in their order: load; needs a request; stop; show without a request; then
     `adapters.sb1`, `loadFacts`, `sb1LoginOptions`, the secret and `createClient`, where the first failure gives one `check failed` line and the lines of step 1.
   - The refresh gets `io.now`, `io.sleep` and `io.randomBytes`, and a login from `createSb1Login` on `io.http` with `callLine` as its log.
   - `command.begun` is set at the start of the call of `refreshTokens`, before anything in it can throw. That is right after the claim was saved, so an
     exception from then on gives exit code 2, and one of `randomBytes` before it gives 1.
   - `consent-expired` gives `checked, not active` without a failure. Any other error gives its `check failed` line at once, with the kind of the cause for
     `refresh-failed`. Then the document is loaded again, `now()` is read once, and the lines of `status` and the `checked` line follow from it. The end in that
     line is the one of the refresh. When the document cannot be used, only its own line is added.
   - `accessToken()` is not called, and the result of the refresh does not leave this file.
7. Full check: no further files. Done when every part of `pnpm check` passes, except the parts that only the AI sandbox makes fail.
   - Confirm with `git diff 6cc5fd8 --stat` that no test, helper, fixture, SPEC, `index.ts`, `types.ts` or `main.ts` changed, and nothing outside
     `src/consent-command` but the task file, this plan and `docs/STATUS.md`.
   - Bring the comments at the head of the changed files up to date where they speak of one route only.

## Files to touch
All in `src/consent-command/`:
- `stored-access.ts`: the views of a document for each route, and "empty" for either kind.
- `stored-changes.ts`: loading and replacing either kind, `changeAccess`, `stopUsingAccess`, the moved `dropExpired`.
- `sb1-refresh.ts`: the internal function with the choice about the counted end.
- `output.ts`: the new lines, and the lines of `status` for a `StoredAccess`.
- `bank-run.ts`: loading for a route, the other-route line, the shared rule for the stop signal.
- `start-steps.ts`: the banks of both routes, and the reader of the client id and secret.
- `start.ts`: `status`, `revoke` and `revoke --forget` for banks of both routes; step 7 with the other route.
- `status.ts`, `revoke.ts`: the branch for an SB1 bank.
- `check-sb1.ts` (new): `status --check` for one SB1 bank.
- `give.ts`: only the flag for the other route in `summary`.

Also `docs/tasks/T156-consent-sb1-status-revoke.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `index.ts`, `types.ts`, `main.ts`, `command.ts` (unless a type needs it), `sb1-options.ts`, both functions that read, `SPEC.md`, `CLAUDE.md`,
`package.json`, `src/store`, `src/config`, the adapters.

## Acceptance criteria
- [ ] SL7 Status: met by steps 1, 2 and 4, checked by `sb1-commands.examples.test.ts` (T1, T2, T8 to T10, also without settings, facts and credentials).
- [ ] SL8 Status with check: met by steps 5 and 6, checked by `sb1-commands.examples.test.ts` (T3 to T7) and the "SL8" parts of `sb1-commands.test.ts`.
- [ ] SL9 Revoke and forget: met by steps 1 and 3, checked by `sb1-commands.examples.test.ts` (R6 to R11, also without facts and credentials) and the "SL9"
      parts of `sb1-commands.test.ts`.
- [ ] SL12 Secrecy and wiring, the part of T156: met by steps 2, 3, 4 and 6, checked by `sb1-commands.examples.test.ts` (each example with markers),
      `consent-command.exports.test.ts` (names and imports) and `pnpm fixtures:check`.
- [ ] SL13 Details: met by steps 2 to 6, checked by `sb1-commands.examples.test.ts` (T11 to T17, R12 to R19) and the "SL13" parts of `sb1-commands.test.ts`.
- [ ] CC15 to CC18, CC29 and CC30 as amended: met by steps 1 to 4, checked by `status.test.ts`, `status-check.test.ts`, `revoke.test.ts`, `revoke.forget.test.ts`,
      `other.refusals.test.ts` and `other.output.test.ts`.
- [ ] The property tests of § Invariants of this section about these commands: met by steps 1, 3, 5 and 6, checked by `sb1-commands.properties.test.ts`.

## Risks
- Security, a token in a line: `errorText` builds a text only from the kind, a status and the id of a fact. No line gets an exception, a result of the refresh or a
  document as a whole. The markers in the examples check every line and file.
- Security, a revoked token that comes back: `revoke` changes the newest document, and a refresh that runs at the same time then finds no `current` and gives
  `conflict`. Step 1 may not weaken the conditions in `useGrant` and `saveRefusal`; the property test covers this order.
- Security, a wider use of the refresh after the counted end: the choice is not exported and has no default, so each of the two callers says what it wants.
- The commands for the aggregator use the same `load`, `change` and `replace`. The 900 tests that pass now must pass after each step. If one fails, repair the
  step, never the test.
- A flag for the other route that `give` does not look at would let it end with 0 after such a line. No approved test covers this rare order; step 2 names it. [U]
- The facts file is read again for each SB1 bank, just before its request, as the SPEC says. When it disappears after the start of a run with an aggregator bank,
  `facts-unreadable` can then be seen in that case too. That is an honest line, so nothing is built against it. [U]
- Most of the facts that the login needs are still [?], so on a real config `status --check` gives `fact-unknown` for an SB1 bank, and no `give` can save a
  document yet. This does not hold up the task: all tests use synthetic facts. [V] (read in `data/facts.json`)
- ADR 0024 is proposed, not accepted [V] (read there). The task builds what the approved SPEC section says and changes no ADR.
- The nine failures that an earlier session saw in `src/actual-sync` in the AI sandbox were not looked into [U]. The implementer compares them with the same
  tests on `main` when they come back, and reports them; no file of this task is used there.

## Open questions
- SPEC-QUESTION of the tests phase: when the document is of the other route or cannot be read after the refresh of `status --check`, is a `check failed` line of that
  refresh written too, or only the line about the document? Recommended, and used in this plan: both. Step 7 of the SPEC is about the lines of `status`, and the
  user should see that the refresh failed. The approved tests accept both readings. [U]

## Check commands
- After each step, together in one go: `pnpm typecheck`, `pnpm lint` and `pnpm exec vitest run src/consent-command` (about 16 seconds). `pnpm test -- <file>` runs the
  whole suite, so use `pnpm exec vitest run <file>` for one file.
- `pnpm check:fast` at the end of steps 2 and 6.
- `pnpm check` before `/end-session`. `pnpm format:check` can stop on a placeholder file of the sandbox, and `pnpm test` on tests that fail only there. Then run
  the parts after it in parallel, in one go, and report each: `pnpm test:tools`, `pnpm test:golden`, `pnpm fixtures:check`, `pnpm secrets:scan` and
  `pnpm public:check`. Do not run them beside `pnpm test`: some of its tests depend on timing.
