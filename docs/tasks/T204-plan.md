# Plan: T204 Ingest: tell the SB1 reader how long the answers for other accounts were

Source: `src/ingest/SPEC.md` § Numbers of other accounts (OM1 to OM10, OX1 to OX8) and its approved tests, which are frozen. All code goes into `accountFetcher` and its helpers in `src/ingest/sb1-route.ts`.
No signature, exported name, config option, stored field, fact or dependency changes. The adapter already takes `othersMost` and gives `requests`.

## Steps (at most 7)
1. Pass the numbers: `src/ingest/sb1-route.ts`. Done when `pnpm test src/ingest/sb1-route.request src/ingest/sb1-route.run.test.ts` passes, and in `pnpm test src/ingest/sb1-route.others.test.ts` the tests of OM1, OM2, OM3 and
   OM7 pass, except those of OM2 whose extra request was refused.
   - The type of what the route takes from an answer (`ReaderParts`) also gets `most` and `stoppedBy`. `request` takes them out of `requests` inside its `try`, and gets `othersMost` as a parameter that is always passed, also when null.
   - New state in the closure: a `Map` from account id to the highest `most` of that account. A small helper gives the highest number of the accounts other than this one, or null when there is none. Test for an absent number
     with `null`, never by truth: 0 is a number.
   - Work out `othersMost` once for each `fetchAccount`, after the three checks of "nothing to ask", and use it for both calls of the reader.
   - Save the number only from the answer that counts, after the second try and after the check for an answer that is null. Keep the higher one when the account already has a number. A `most` of null saves nothing.
2. Act on the error of the extra request: `src/ingest/sb1-route.ts`. Done when `pnpm test src/ingest/sb1-route src/import-command/run.sb1` passes completely (347 tests now, 57 of them failing).
   - Where a refused balance makes the route forget the token, a `stoppedBy` of `access-refused` does so too. Nothing is asked for again, and the route does not stop.
   - The reason to stop is the first of: the rate limit of the transactions, that of the balance, that of the extra request. Build the last one with `readError`, so that only the fields of `RouteError` are kept. A
     `retryAfterSeconds` of 0 or null is a rate limit like any other.
   - `resultOf` does not look at `stoppedBy` or `most`: both parts stay as they arrived, and neither value reaches an outcome.
   - Bring the comments up to date: that of `ReaderParts`, that of the closure (it holds the numbers too), and the one about what is kept beside a rate limit.
3. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - `git diff --stat` since the commit "T204: hand-off tests" shows, outside `docs/`, only `src/ingest/sb1-route.ts`.

## Files to touch
- `src/ingest/sb1-route.ts`: the numbers of the accounts, `othersMost` in each call of the reader, and the two reactions to `stoppedBy`.
- `docs/tasks/T204-ingest-sb1-other-accounts.md` and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] OM1 Request: met by step 1, checked by `src/ingest/sb1-route.others.test.ts` and `src/ingest/sb1-route.request.test.ts`.
- [ ] OM2 What counts: met by steps 1 and 2, checked by `src/ingest/sb1-route.others.test.ts`.
- [ ] OM3 Second call: met by step 1, checked by `src/ingest/sb1-route.others.test.ts`.
- [ ] OM4 Extra request refused: met by step 2, checked by `src/ingest/sb1-route.others.test.ts`.
- [ ] OM5 Extra request limited: met by step 2, checked by `src/ingest/sb1-route.others.test.ts` and `src/ingest/sb1-route.others-run.test.ts`.
- [ ] OM6 Other errors of it: met by step 2, checked by `src/ingest/sb1-route.others.test.ts`.
- [ ] OM7 One run, one bank: met by step 1, checked by `src/ingest/sb1-route.others.test.ts`.
- [ ] OM8 Leftover: the parsers do not change; held by steps 1 and 2, checked by `src/ingest/sb1-route.others.test.ts` and `src/ingest/sb1-route.others-run.test.ts`.
- [ ] OM9 In the import command: met by step 1, checked by `src/import-command/run.sb1.others.test.ts`.
- [ ] OM10 Secrecy, examples and invariants: met by steps 1 and 2, checked by `src/ingest/sb1-route.others-run.test.ts`, `src/ingest/sb1-route.properties.test.ts`, `src/ingest/sb1-route.others-properties.test.ts` and
      `pnpm fixtures:check`.

## Risks
- Security: a refused token that is sent again. The forgetting of step 2 prevents it; the second invariant in `sb1-route.properties.test.ts` checks it with 2000 runs.
- Security: a number or the error of the extra request could be shown. They stay in the closure, and the error for later accounts is built anew; OM10 checks outcomes, stored state and the printed route.
- Accuracy: an account that gets its own number could make a cut list count as complete, and items would then be missing. The helper leaves out the account that is asked for; OM1 and the first invariant check it.
- Accuracy: one limit for all accounts of a bank is an assumption (A1 of the adapter). [U] No test can show it for the bank. The check by hand under "Before first use" in the task file stays.
- Quota: the two calls of the reader stay written out, with no loop and no third call. The third invariant checks the bounds.
- In the AI sandbox 9 tests of B11 and B14 in `src/actual-sync` fail. [V] (`pnpm test src/actual-sync`, run in this phase) With the 57 tests that wait for this code they are all 66 failures of the whole suite now, so after
  step 2 only those 9 may fail there.
- `pnpm format:check` for the whole tree fails in the sandbox [V] (Progress of the tests phase), and `pnpm check` stops at its first failure. So run its parts one by one, and `biome ci src tests fixtures` for the format.
- `pnpm test -- <path>` ran the whole suite in this phase. [V] `pnpm test <path>`, without `--`, runs only the named files.

## Open questions
None

## Check commands
- `pnpm check:fast` after each step (after step 1 the tests of step 2 still fail); the parts of `pnpm check` before `/end-session`.
