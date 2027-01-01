# Plan: T184 Ingest: route for the SB1 adapter

Source: `src/ingest/SPEC.md` § SB1 route (SX1 to SX12, RX1 to RX9) and its approved tests `src/ingest/sb1-route.*.test.ts`, which are frozen. The three types are in `src/ingest/types.ts` already.
All code goes into one new file, `src/ingest/sb1-route.ts`, next to the aggregator route in `route.ts`. The run, the due rule, the import, the stored state, the adapter and the consent command do not change.

## Steps (at most 7)
1. The route without its requests: `src/ingest/sb1-route.ts` (new), `src/ingest/index.ts`. Done when `pnpm test src/ingest/sb1-route.wiring` passes and `pnpm typecheck` is clean.
   - Move the signature of `createSb1Route` with its comments from `index.ts`, word for word. `index.ts` then has `export { createSb1Route } from "./sb1-route.js";`; the stub, its lint exception and the imports that only
     the stub needed go away.
   - Order: the wiring errors first (`RangeError` for a double `accountId`, a double `accountKey`, or an `overlapDays` that is not a safe integer or is below 0; fixed messages without a value), then `ingestRules`,
     then `needed` = the higher of 1 and `rules.matchWindowDays`, and `overlap-too-short` when `overlapDays` is below it.
   - `parseTransactions` and `parseBalance` call those of the adapter with the profile and `parseRules`. Of an error only `kind`. `incomplete` is added only when the list of the adapter is not empty (spread of `{}` or
     `{ incomplete }`; `exactOptionalPropertyTypes` is on). They read no state of the route.
   - `fetchAccount` is a placeholder that throws, for this step only.
2. `fetchAccount`: `src/ingest/sb1-route.ts`. Done when `pnpm test src/ingest/sb1-route` passes completely.
   - State in the closure, never on the returned object: the id of the consent, the token held with its end as milliseconds (or null), and the `RouteError` with which the route stopped (or null). A function that
     changes this state returns what the caller needs, because TypeScript keeps its narrowing of a `let` across a call.
   - Nothing to ask, in this order: no link, stopped, no consent.
   - A helper for a new token: forgets the held one, calls `access` once with the current id, and reads the id, the end and `accessToken()` inside one `try`. It gives the token, or stops the route and gives the error. A
     `catch` has no binding, so what was thrown is never looked at. The mapping of the errors is a `switch` over all kinds with fixed codes, as in the table "Errors of `access`".
   - The held token is used only while `now()` is before its end. Read `now()` inside a `try`; compare with `<`, so that `NaN` counts as ended. A token that just arrived skips this check.
   - A helper for a request: calls the reader and takes `transactions` and `balance` out of the answer inside one `try`; on a failure it gives `failed` with `unexpected` for both parts, and the route keeps its token
     and goes on.
   - Transactions refused: one new token and one more request; from here on only the second answer is looked at. Refused again: forget the token, stop with `access-refused`, and give that for both parts, whatever the
     balance is.
   - After the answer that counts: a balance that is `access-refused` makes the route forget the token; a `rate-limited` part stops the route, that of the transactions before that of the balance. Both can apply to one
     answer (RX2 f). `retryAfterSeconds` null or 0 is a rate limit like any other: test for the error, never for the number.
   - The result is built anew: `{ window, pages }`, the body, or a new error object with only the fields of `RouteError`. No account id, status, attempts or cause goes along.
3. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - `git diff main -- src ':!*.test.ts' ':!*.md'` shows only `src/ingest/sb1-route.ts`, `src/ingest/index.ts` and `src/ingest/types.ts` (the types of the tests phase), and `git diff` since the commit "T184: hand-off
     tests" shows no test, helper or fixture.
   - The SPECs and `src/ingest/CLAUDE.md` already say "built by T184". Nothing in them has to change.

## Files to touch
- `src/ingest/sb1-route.ts`: new; `createSb1Route` and its internal helpers.
- `src/ingest/index.ts`: the stub becomes a re-export.
- `docs/tasks/T184-ingest-sb1-route.md` and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] SX1 Wiring: met by step 1, checked by `sb1-route.wiring.test.ts`, `pnpm typecheck`, and the lists of exports and source checks in `dedup.boundaries.test.ts`, `dedup.amounts.test.ts` and `imported-day.test.ts`.
- [ ] SX2 Overlap: met by step 1, checked by `sb1-route.wiring.test.ts`.
- [ ] SX3 Request: met by step 2, checked by `sb1-route.request.test.ts`.
- [ ] SX4 When a token is asked for: met by steps 1 and 2, checked by `sb1-route.request.test.ts` and `sb1-route.run.test.ts` (leftover).
- [ ] SX5 Refused token: met by step 2, checked by `sb1-route.errors.test.ts`.
- [ ] SX6 Consent id: met by step 2, checked by `sb1-route.request.test.ts`.
- [ ] SX7 No access: met by step 2, checked by `sb1-route.errors.test.ts`.
- [ ] SX8 Errors of the reader: met by step 2, checked by `sb1-route.errors.test.ts`.
- [ ] SX9 Parsing: met by step 1, and by step 2 for a route that has stopped, checked by `sb1-route.parse.test.ts`.
- [ ] SX10 Secrecy: met by steps 1 and 2, checked by `sb1-route.secrets.test.ts`.
- [ ] SX11 Access in a run: met by step 2, checked by `sb1-route.run.test.ts`.
- [ ] SX12 Answers in a run, examples and invariants: met by steps 1 and 2, checked by `sb1-route.run.test.ts`, `sb1-route.properties.test.ts`, `sb1-route.parse.test.ts` and `pnpm fixtures:check`.

## Risks
- Security: a token or a key could reach an error, a message or a print of the route. Closures, fixed codes, `catch` without a binding and errors that are built anew prevent it; SX10 and SX11 check it with markers.
- Security: a refused token reported as `consent-expired` would block a valid access until a new login. `consent-expired` comes from two places only: no consent, and `no-consent` or `consent-expired` of `access`. An
  invariant test checks it.
- Quota: a loop of refreshes. The second request is written out, not a loop, so one account costs at most two calls of `access` and two of the reader. An invariant test checks it.
- `fetchAccount` must never reject, although `runImport` would catch it: the route would then not have stopped. Every call of `access`, `accessToken`, `now` and the reader is inside a `try`. [V] (`request` in
  `src/ingest/import-run.ts`, read on 2026-12-30)
- Before this change 150 tests in the 7 files `sb1-route.*.test.ts` fail on the stub, and all others in `src/ingest` pass. [V] (`pnpm test src/ingest`, run on 2026-12-30)
- In the AI sandbox 9 tests of B11 and B14 in `src/actual-sync` failed in T182 for reasons of the sandbox. [L] (noted in the plan of T182, not run again here) Only those may fail after this change.
- `pnpm format:check` stops on a placeholder file of the sandbox. Run Biome on `src`, `docs` and `tests` instead. [V] (noted in the tests phase) Because `pnpm check` stops at its first failure, run its parts one by one
  here.

## Open questions
- When the first answer has `access-refused` for the transactions and `rate-limited` for the balance, does the route still ask for a second token, and does that rate limit count later? (The SPEC-QUESTION of the tests
  phase.) Recommended, and built that way: yes, step 4 of the SPEC holds, only the second answer counts, and the rate limit of the first is not remembered. [U]
  - The reader of the adapter never gives this answer: when the transactions are refused it does not send the second request, and gives the refusal for both parts. [V] (`src/adapters/sb1/reader.ts`, read on 2026-12-30)
    So the choice has no effect in use, and no test has to be added.

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
- pnpm test src/ingest/sb1-route for the tests of this task; pnpm test src/ingest for the module (without `--`, which ran the whole suite in T182)
