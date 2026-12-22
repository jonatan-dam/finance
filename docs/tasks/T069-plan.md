# Plan: T069 Ingest: import run

Source: `src/ingest/SPEC.md` § Order of a run and § Acceptance criteria › Schedule (F7 to F10, F12 to F16, F18 to F22,
F25, F37). Approved tests, frozen: the nine `src/ingest/import-run.*.test.ts` files, and the two changed lists in
`src/ingest/dedup.boundaries.test.ts` and `src/ingest/dedup.amounts.test.ts`.

State at plan time [V] (local run, 2026-12-22): in `src/ingest` 172 tests fail and 766 pass. All 172 are in the nine new
files, because `runImport` in `src/ingest/index.ts` is a stub. Type check, lint, golden tests, tool tests and the three
scans pass. The types of the run are in place in `src/ingest/types.ts`.

## Steps (at most 7)
1. Shared pieces: `src/ingest/schedule.ts`, `src/ingest/import-stored.ts`. Done when `pnpm typecheck` passes and the
   `schedule.*` and `import-stored*` tests still pass.
   - In `schedule.ts`, only add `export` to `localMinute`, `requireInteger` and `FIRST_DAY_NUMBER`. In
     `import-stored.ts`, only add `export` to `stored`. No behaviour changes, and `index.ts` exports none of them.
2. Arguments: `src/ingest/import-run.ts` (new), `src/ingest/index.ts`. Done when the F7 tests in
   `import-run.arguments.test.ts` pass, except the one with a bank without accounts, which needs step 4.
   - `runImport` is `async`, so a wiring error rejects and is never thrown at the call.
   - One helper reads the clock: a `now()` that throws gives `new Date(NaN)`, and the thrown error is not read. So a
     throwing clock and an invalid date take the same path everywhere.
   - `RangeError` checks first. `requireInteger` for each number, with the name of the input field (`overlapDays` from 0,
     the others from 1, `configMaxPerDay` only when not null). `decideFetch(null, null, rules, now)` checks `now`, the
     time zone and `times` in one call. `fetchWindow(today, today, window)` and `fetchWindow(null, today, window)` check
     how far back the two window fields go. For `rawRetentionDays`, compare day numbers with `FIRST_DAY_NUMBER`.
   - An account id, or a `bankId`, that occurs twice: a fixed text without the value.
   - Then `limit-above-fact`, then `too-many-sync-times`. `maxPerDay` is `configMaxPerDay ?? factMaxPerDay`.
   - In `index.ts`, replace the stub with a re-export, and remove the imports that only the stub needed.
3. Changes of a state, pure: `src/ingest/run-state.ts` (new). Done when `pnpm typecheck` passes; steps 4 to 6 test it.
   - The empty state, for revision 0.
   - Without old responses: the numbers to delete and the new state, or null when none is old. Compare day numbers
     (`dayNumber(day) < dayNumber(today) - rawRetentionDays`), so no date before the year 0000 is ever made. A pointer to
     a deleted number becomes null.
   - With an attempt: `attempts` + 1, and `countThatDay` + 1 on the same day, else 1.
   - The end of a pause, from the parts that are `rate-limited`. Seconds count only when they are a number of at least 0:
     `Math.ceil(seconds * 1000)`; else the minutes. Take the longest, and at most 31 days (a named constant).
   - With an answer: `raws` sorted by number, the pointers of the parts that succeeded (not when `raws` already holds a
     higher number), `pausedUntil` and `expiredConsent`. Compare two pauses as instants, not as texts, and keep the
     stored one when it is later. The result says whether anything changed and whether the response is late.
4. Order of accounts, and steps 1 to 4 of the SPEC: `src/ingest/import-run.ts`. Done when the F19 tests, the skip
   reasons of F14 and the conflicts of SPEC step 3 (F18) pass where no fetch is needed.
   - Before each account: ask `stopped()`, unless it was true before; a throw counts as true. Only after a "no", and
     before the first account of a bank that is started, read the states of all accounts of that bank. A state that
     cannot be read or is not valid does not count.
   - Then read `now` for the account, after the bank's states, so it is not older than needed. When `localMinute` refuses
     it: `skipped`, `clock`, and no store call for the account.
   - Load: `stored(...)`, then revision 0 or `isFetchState`. Retry: only when a pointer is set, `importStored`, then load
     again. Delete: at most 3 commits, each after a conflict on a newly loaded state. After a commit, go on with the new
     state and the revision that `commit` returned.
   - Decide: call `decideFetch` first. `no-consent` and `consent-expired` from it stand; else the rule for the bank gives
     `consent-expired`; else not linked gives `not-linked`; else its answer. This gives the order of the SPEC without a
     second check of `validUntil`.
   - `fetchWindow` in `try`/`catch`: a throw gives `error`, `stored-invalid`, before any attempt is saved.
   - Every outcome from here on keeps `retried`. Call `report` in `try`/`catch` right after the account is finished.
5. The attempt, the request and the raw response, SPEC steps 5 and 6: `src/ingest/import-run.ts`. Done when F8, F9, F13,
   F14 and F15 pass, except the tests that expect an import.
   - One commit for the attempt, without a second try. `revision-conflict` gives `busy`; any other error `storage`.
   - `await route.fetchAccount(...)` and the check of its answer are in one `try`. A throw, or an answer without two
     results of the right shape, gives `unexpected` for both parts. The error is never read.
   - Read `now` again. When it is refused, use the one from the start of the account.
   - With `consent-expired` in either part, mark the bank as expired **before** the commit, so that it also holds when
     the commit fails.
   - When both parts failed and neither is `rate-limited` or `consent-expired`, stop here: no read and no commit.
   - Else at most 3 tries. **Each try, the first one too, loads the state first**, then computes the changes and commits.
     When nothing changes, there is no commit. The tests count commits, so a try on the revision from SPEC step 5 fails.
   - `putRaw` is `{ day, transactions, balances }` with the day of the attempt, and only when a part succeeded. Leave the
     key out otherwise (`exactOptionalPropertyTypes`).
6. The import, SPEC step 7: `src/ingest/import-run.ts`. Done when all of `src/ingest` passes.
   - No raw response: `imported` null. A late response: `none` for both parts. Else `importStored` with the day of the
     second `now`, so events get the new day after midnight while the balance keeps the day of the attempt.
7. Full check: no further files. Done when every part of `pnpm check` passes, except the sandbox-only failures in Risks.
   - Format only the module: `pnpm exec biome format --write src/ingest`.
   - Confirm with `git diff --name-only` that no test, fixture, helper or SPEC changed.

## Files to touch
- `src/ingest/import-run.ts` (new): `runImport`, the checks of its arguments, and the steps for one account.
- `src/ingest/run-state.ts` (new): the pure changes of a `FetchState`.
- `src/ingest/schedule.ts`: three names are exported inside the module; no other change.
- `src/ingest/import-stored.ts`: `stored` is exported inside the module; no other change.
- `src/ingest/index.ts`: a re-export in place of the stub.
- `docs/tasks/T069-ingest-import-run.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/ingest/types.ts` (done in the tests phase), all other files of `src/ingest`, `src/store`,
`src/config`, `src/adapters`, `data/`, every test, fixture, helper and SPEC.

## Acceptance criteria
- [ ] F7 Wiring errors and error values before any call: met by step 2, checked by
      `src/ingest/import-run.arguments.test.ts`.
- [ ] F8 The attempt is committed before the request: met by step 5, checked by `src/ingest/import-run.storing.test.ts`.
- [ ] F9 The raw response is committed before any parser: met by steps 5 and 6, checked by
      `src/ingest/import-run.storing.test.ts`.
- [ ] F10 Records, events, balance, state and counts after a fetch (and F11 in a run): met by step 6, checked by
      `src/ingest/import-run.storing.test.ts`.
- [ ] F12 One part fails, or both (and F17 in a run): met by steps 3, 5 and 6, checked by
      `src/ingest/import-run.storing.test.ts`.
- [ ] F13 Pause after a rate limit: met by steps 3 and 5, checked by `src/ingest/import-run.limits.test.ts`.
- [ ] F14 Expired or missing consent, and the order of the reasons: met by steps 4 and 5, checked by
      `src/ingest/import-run.limits.test.ts`.
- [ ] F15 Other errors, and a route that breaks its contract: met by step 5, checked by
      `src/ingest/import-run.limits.test.ts`.
- [ ] F16 A crash is repaired, and a failed import does not stop a fetch: met by steps 4 to 6, checked by
      `src/ingest/import-run.recovery.test.ts`.
- [ ] F18 Two runs at the same time, a late response, conflicts: met by steps 3 to 6, checked by
      `src/ingest/import-run.overlap.test.ts`.
- [ ] F19 Old raw responses: met by steps 3 and 4, checked by `src/ingest/import-run.recovery.test.ts`.
- [ ] F20 Invalid state and store errors: met by steps 4 and 5, checked by `src/ingest/import-run.errors.test.ts`.
- [ ] F21 Order, `report`, `stopped` and a failing clock: met by steps 4 and 5, checked by
      `src/ingest/import-run.order.test.ts`.
- [ ] F22 No marker in an outcome, error or message, and no `console`: met by steps 2 to 6, checked by
      `src/ingest/import-run.errors.test.ts` and `src/ingest/dedup.boundaries.test.ts`.
- [ ] F25 (the part of this task) Examples X1 to X9, and the boundary test of D18: met by step 6, checked by
      `src/ingest/import-run.examples.test.ts`, `src/ingest/dedup.boundaries.test.ts` and `pnpm fixtures:check`.
- [ ] F37 Exports: met by step 2, checked by `src/ingest/dedup.boundaries.test.ts`, `src/ingest/dedup.amounts.test.ts`,
      `src/ingest/import-run.arguments.test.ts` and `pnpm typecheck`.
- [ ] Invariants about sequences of runs: met by steps 3 to 6, checked by `src/ingest/import-run.properties.test.ts`.

## Risks
- Security, an extra request: only the committed attempt protects the daily limit. The code has one call of
  `fetchAccount`, and it comes right after the successful commit of the attempt. The reviewer checks this by reading.
- Security, bank text in an outcome: a `failed` code of the route is passed on as it is. The aggregator route gives only
  fixed kind names [V] (repository source); another route must keep the same contract.
- How much of the answer is checked is not in the SPEC. Decided: `ok` is true or false; a transactions value is an
  object and a balance a text; an error has one of the three kinds, and `failed` has a text as code. More, such as an
  answer without pages, is left to the check in `importStored`, so the response is still stored [U: decision].
- A state that cannot be read in SPEC step 6 gives `error` with its code, like a failed commit. The response is then
  lost, but the attempt counts [U: decision].
- An expired consent that another run saves after this run has read the bank's states stops only that account here,
  through `decideFetch`. The SPEC names only the read at the start of the bank and this run's own attempts, so nothing
  is added [U: decision].
- The boundary test refuses the texts `fetch(`, `console.`, `new Date()` without an argument, timers, and the words
  `process` and `crypto` in module code [V] (repository source). Do not name a function `fetch`. `new Date(NaN)` and
  `new Date(text)` are allowed.
- 3 tries, 31 days and the factors for milliseconds are technical bounds from the SPEC, not facts. The daily limit and
  the pause in minutes come from the input.
- Size: seven steps for one function. If the context limit comes first, hand off after step 4 or 5; each leaves code
  that passes the type check.
- Sandbox only: `format:check` stops on a placeholder file, which also stops `pnpm check` [L] (seen in T068), and 9 tests
  of B11 and B14 in `src/actual-sync` fail [V] (local run, 2026-12-22). Run the parts on their own and report each
  result. Stage files by name.

## Open questions
The question comes from the tests phase, and no test covers it. The recommended answer is what step 4 builds, unless the
owner says otherwise at the gate.

- SPEC-QUESTION: § Order of a run says that nothing is read for a `stopped` account, and also that the states of all
  accounts of a bank are read at its start. May an account that is stopped later have been read there? Recommended: yes.
  The read is needed for the rule on expired consents, writes nothing and sends no request. When `stopped()` is already
  true at the first account of a bank, nothing of that bank is read. A later spec change can add this as one sentence.

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/ingest` for this module only, in about a second.
  `pnpm test -- src/ingest` runs the whole suite, so do not use it for that.
- `pnpm check` before `/end-session`; in the sandbox its parts one by one, as separate commands started at the same time:
  `typecheck`, `lint`, `pnpm exec biome ci src/ingest`, `test`, `test:golden`, `fixtures:check`, `secrets:scan`,
  `public:check`, and `test:tools` as three commands: `node --test` with `tests/public-check/`, `tests/hooks/` and
  `tests/runner/`.
