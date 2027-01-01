# Plan: T201 SB1 adapter: lists of transactions without the row limit

Source: `src/adapters/sb1/SPEC.md` § Cut lists (CL1 to CL10, C1 to C8) and the approved tests that Progress lists, which are frozen. The reader and the parser use the same two functions to judge a list, in one
new internal file, so that they cannot disagree. The reader makes the extra request; the parser works the verdict out again from the stored text.

## Steps (at most 7)
1. Shared rules: `src/adapters/sb1/day.ts`, `src/adapters/sb1/cut-list.ts` (new, internal). Done when `pnpm typecheck` and `pnpm lint` pass.
   - `day.ts`: move `isDay` from `reader.ts` to here. Add a function that gives the day a number of days later or earlier, counted in UTC, or null when the year cannot be written with four digits. 366 days before any
     day of year 0 is in the year before it, so null comes exactly for a `from` before `0001-01-01`. Read the start with `new Date("<day>T00:00:00.000Z")`, not `Date.UTC`, which takes the years 0 to 99 for 1900 to 1999.
   - `cut-list.ts`, first function: the items of an answer, which is its list `transactions`, or null when that is no list or `hasErrors` is true.
   - `cut-list.ts`, second function: whole or not, from the items, `longer` and `others` (number or null). Whole when *n* is below the higher of 1 and `longer`; or when `others` is not null, *n* is below it, and the list
     is close. Close: `dayOf(get(item, "date"))` is not null for every item, and the last day is at most 2 days after the first. Use the lowest and highest day, not the first and last item.
   - 366 and 2 are named constants with a comment. They are rules of the SPEC, and `data/` has no value 366.
2. Parser: `src/adapters/sb1/parse.ts`, `src/adapters/sb1/types.ts` (`Sb1Incomplete` loses "row-limit"). Done when `sb1.parse.batch`, `.properties`, `.types` and the cases "CL7 a close list and others, in the parser" pass, and
   in `sb1.parse.shape` only the case that uses the reader still fails.
   - `rowLimitOf` becomes a reader for `longer` and `others`: null stays null; a `JsonNumber` of digits only that is a safe integer gives the number; everything else, also absent, is invalid. Keep invalid apart from null.
   - Order: one text, JSON, then "shape" unless both numbers are valid, `lists` is a list with exactly one entry, `as` is "first", `from` and `to` are equal to those of `raw.window`, both are real days and `from` is not after
     `to`, and `answer` has a list `transactions` of objects. Other members are ignored.
   - Reasons in the order `errors` or `not-shown`, then `skipped`. An answer with errors is never `not-shown`. Skipped items count in *n*, and their days count for close.
3. Number of requests: `src/adapters/sb1/get-request.ts`, `src/adapters/sb1/reader.ts`. Done when `pnpm typecheck` passes and no more tests fail than before the step.
   - `getBody` gives its result together with the number of requests that it sent, for every outcome. The callers take the result out. Nothing else changes: same order, log entries, retries and errors.
4. No row limit: `src/adapters/sb1/types.ts` (`Sb1ReaderOptions`), `src/adapters/sb1/reader-options.ts`, `src/adapters/sb1/reader.ts`, `src/consent-command/sb1-reader-options.ts`. Done when `sb1-reader-options.test.ts`,
   `sb1-give.*.test.ts` and `sb1.reader.options.test.ts` pass.
   - The option, its check, `parseRowLimit`, the reading of the fact and the parameter in the address go. Both checks that refuse a `transactionsRequest` with `rowLimit` stay.
   - `reader.ts` writes the new stored text, for now with `longer` null. The days need no escaping, because `isDay` has checked them, and the body is JSON, because `parseJson` has read it.
   - In `sb1-reader-options.ts` the comment "the reader adds it" is wrong now: no value is known to work, so none is sent.
5. The longer period: `src/adapters/sb1/reader.ts`, `src/adapters/sb1/types.ts` (`requests` required, comments on stubs gone), `src/ingest/sb1-route.ts` (type annotations only, see Open questions). Done when all of
   `src/adapters/sb1` passes.
   - `othersMost`: absent and null are null. A number that is not a safe integer ≥ 0 throws a `RangeError` with a fixed text, before the token is looked at. `fetchAccount` is `async`, so it rejects.
   - A refusal before a request has `requests` `{ sent: 0, most: null, stoppedBy: null }`. `access-refused` for the first list gives the balance the same error, as before, with the real `sent`.
   - First list: `parseJson` decides on "json", as now. To judge it, read it with `parseJsonNumbers`, because `dayOf` needs the text of the numbers; when only that fails, use the value of `parseJson`, so no item has a day.
   - Send the longer period, after the balance, only when all of these hold: the first list has items to judge and is not whole with `longer` null; the balance has no `access-refused` or `rate-limited`; the first list took
     fewer requests than the higher of `maxRetries` + 1 and 2; the start day is not null.
   - Send it with `getBody`, the same token and key, `op` "transactions", and `maxRetries` 0 in place of the option. So it is sent once, never sleeps, and has `attempt` 1 in the log.
   - Its answer gives only a number or an error: a failed request its error, but null for `client-error`; not JSON "json"; errors in the answer null, looked at first; no list "shape". Only an answer without errors
     and with a list sets `longer`. Its text is not kept, returned or logged.
   - `most` is the highest number of items of the answers that could be judged, else null. `sent` is the sum of both calls of `getBody`.
   - `src/ingest/sb1-route.ts`: one local type `Pick<AccountFetch, "transactions" | "balance">`, used by `isRefused`, `resultOf` and `request`. No line that runs changes.
6. Full check: no further files. Done when the tests of `src/adapters/sb1`, `src/consent-command`, `src/ingest`, `src/import-command` and `src/reconcile` all pass, and so does every part of `pnpm check`, except the known
   sandbox failures under Risks.
   - `git diff` since the commit "T201: hand-off tests, cut lists, consent and import" shows no test, helper, fixture, SPEC or `CLAUDE.md`, and in `src/ingest` only types.
   - A search for the row limit in `src`, tests excluded, finds only the two checks that refuse the parameter, and comments on them.

## Files to touch
- `src/adapters/sb1/cut-list.ts`: new; which items of an answer count, and when a list is whole. Not exported from `index.ts`.
- `src/adapters/sb1/day.ts`: `isDay` moves here; a day plus or minus a number of days.
- `src/adapters/sb1/parse.ts`: the new shape and the reason `not-shown`.
- `src/adapters/sb1/get-request.ts`: the number of requests beside the result.
- `src/adapters/sb1/reader-options.ts`: no `rowLimit`.
- `src/adapters/sb1/reader.ts`: no parameter, the new stored text, `othersMost`, the longer period, `requests`; the comment at the top says what it reads of the items.
- `src/adapters/sb1/types.ts`: the three stubs of the tests phase.
- `src/consent-command/sb1-reader-options.ts`: four needed facts.
- `src/ingest/sb1-route.ts`: type annotations only.
- `docs/tasks/T201-sb1-cut-lists.md` and `docs/STATUS.md` at `/end-session`.

`src/adapters/sb1/index.ts` exports `Sb1RequestCount` already, and needs no change.

## Acceptance criteria
- [ ] CL1 Options and request: met by steps 4 and 5, checked by `sb1.cut-lists.types.test.ts`, `sb1.cut-lists.requests.test.ts` and `sb1.reader.options.test.ts`.
- [ ] CL2 Order: met by steps 1 and 5, checked by `sb1.cut-lists.requests.test.ts`.
- [ ] CL3 No extra request: met by steps 1 and 5, checked by `sb1.cut-lists.requests.test.ts`.
- [ ] CL4 Faults: met by steps 3 and 5, checked by `sb1.cut-lists.requests.test.ts`.
- [ ] CL5 Stored text: met by steps 4 and 5, checked by `sb1.cut-lists.requests.test.ts` and `sb1.reader.stored.test.ts`.
- [ ] CL6 Parser, shape: met by step 2, checked by `sb1.parse.shape.test.ts`.
- [ ] CL7 Parser, complete or not: met by steps 1, 2 and 5, checked by `sb1.cut-lists.examples.test.ts`, `sb1.parse.batch.test.ts` and `sb1.parse.properties.test.ts`.
- [ ] CL8 Facts: met by step 4, and by step 5 for the import, checked by `sb1-reader-options.test.ts`, `sb1-give.row-limit.test.ts` and IX4 in `run.sb1.examples.test.ts`.
- [ ] CL9 Secrecy and wiring: met by step 5, checked by `sb1.reader.secrets.test.ts`, `sb1.cut-lists.types.test.ts` and `sb1.wiring.test.ts`.
- [ ] CL10 Invariants: met by steps 1 to 5, checked by `sb1.cut-lists.properties.test.ts`, `sb1.reader.properties.test.ts`, `sb1.wiring.test.ts` and `pnpm fixtures:check`.

## Risks
- Accuracy: a cut list that counts as complete would lose items without a sign. One function judges for both sides, every unclear case gives `not-shown`, and the parser does not trust the reader. Checked by the first
  invariant in `sb1.cut-lists.properties.test.ts`.
- Security: text of the longer answer, a key or the token could reach the result, an error or the log. Only a number or an error leaves that part of the code. Checked by `sb1.reader.secrets.test.ts` and CL5.
- Quota: more requests than before. The extra one is written out once, not in a loop, and only in place of an unused retry. Checked by `sb1.reader.properties.test.ts` ("fetchAccount: at most maxRetries + 1") and CL10.
- The tests of T189, `src/reconcile/sb1-route.*.test.ts`, have to pass unchanged. If one fails, stop and report it, as the SPEC says. Checked by `pnpm exec vitest run src/reconcile/`.
- Whether the bank has one limit for all requests (A1), cuts by number only (A2), and takes a period of more than a year, no test can show [U]/[?]. The check by hand is in the task file under "Before first use".
- Before this change 961 tests in 39 files of the five modules fail on the stubs: 739 in `src/adapters/sb1`, 115 in `src/consent-command`, 83 in `src/import-command`, 24 in `src/ingest` and `src/reconcile`. `pnpm typecheck`
  passes. [V] (run on 2027-01-01) In the proof of the tests phase all of them pass. [V] (Progress of the task)
- In the AI sandbox 9 tests of B11 and B14 in `src/actual-sync` fail for reasons of the sandbox. [V] (`docs/STATUS.md`) Only those may fail after this change. `pnpm format:check` stops at a placeholder file there, so run
  `pnpm exec biome ci src tests fixtures`. `pnpm check` stops at its first failure, so run its parts one by one.
- Two comments in frozen tests (`sb1.parse.types.test.ts` and `sb1.reader.types.test.ts`) say that a stub "still has" the old name. They are out of date after this change and do no harm. `docs/STATUS.md` has them as a follow-up.

## Open questions
- May the type annotations in `src/ingest/sb1-route.ts` change, although the SPEC and the task say that the code of `src/ingest` does not? (First SPEC-QUESTION of the tests phase.) Recommended, and planned that way: yes,
  only the annotations, and nothing that runs. CL9 makes `requests` required, and the route builds a value of that type without it, so it does not compile otherwise. [V] (both files read on 2027-01-01) That the route
  passes no `othersMost` and does not use `requests` stays true. The tests `src/ingest/sb1-route.*.test.ts` check that it behaves as before.
- What is `stoppedBy` when the answer for the longer period has errors and also no list? (Second SPEC-QUESTION.) Recommended, and planned that way: null, because the errors come first. `longer` is null in both readings, so
  the list is `not-shown` all the same. No test has this case. [U]
- What does the reader do with a first list that is JSON, but nested so deeply that `parseJsonNumbers` cannot read it? The SPEC does not say. Recommended, and planned that way: judge it by its errors and its number, and
  call it not close, because no day can be read. So at most one request is spent for nothing: the parser refuses that text with "json", and nothing of it counts as complete. No test has this case. [U]
- Follow-up for the last two: the next spec phase of `src/adapters/sb1/SPEC.md` writes both rules down, each with a test. `docs/STATUS.md` names it.

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
- `pnpm exec vitest run src/adapters/sb1/` takes about 2 s, so use it after every change. The other four modules can run at the same time, each with `--maxWorkers=3`; the slowest takes about 30 s.
