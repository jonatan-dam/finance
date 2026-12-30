---
id: T181
title: "Ingest: route for the SB1 adapter (spec)"
module: ingest
type: spec-only
risk: security
spec: src/ingest/SPEC.md#sb1-route
allow_deps: false
depends_on: [T177, T178, T179]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Specify in `src/ingest/SPEC.md` how an import run uses a bank on the SB1 route: a `BankRoute` on `Sb1Reader`, and what the run does with an answer that is not complete. `src/adapters/sb1/SPEC.md` § Out of scope lists
what this spec has to settle, and `src/consent-command/SPEC.md` § Getting an access token says how a run gets its access token. No code.

The spec has two parts, each with its own anchor and at most 12 acceptance criteria, because each is built by its own task:

1. **Incomplete answer** (anchor `incomplete-answer`, built by T182). It can be merged without the route:
   - How `BankRoute.parseTransactions` says that an answer is not complete, and how the outcome of the run shows it, with kinds and counts only.
   - Its items are imported, `importedTo` stays where it is, and the next window asks for the same days again. Also for a first import, a response left from an earlier run and a late response.
   - What `pendingTransactions` is afterwards, and what §Imported day, §Import progress and the alert for an import that stops then say.
   - The exception to the promise of `FetchBatch.window`, in the comment in `src/core/SPEC.md` § Adapter output types and in `src/core/types.ts`. The shape of the type does not change.
   - Nothing changes for the aggregator route. The approved text and tests that change are named one by one, also those in other modules that use the types.
2. **SB1 route** (anchor `sb1-route`, a later task):
   - The function that makes the route from the reader, the effective profile, the links, the parse rules and a function that gives the access token; and its wiring errors, as for the aggregator route.
   - When the access token is asked for: only when a request is to be sent, once per bank and run, and again only when it has ended or the bank refuses it. What follows when the bank refuses the new one too.
   - Each `Sb1ReadError` and each reason for having no access token as a `RouteError`. Which of them mean that a new login is needed, and which are tried again at the next run.
   - The consent id: a refresh can give another one than the run started with, and the stored `expiredConsent` must not block a valid access.
   - The quota: how many fetches a day the fact `sb1.personal_client.api.request_limits` allows, with the retries of § Number of requests of the adapter. `ImportRunInput` has one daily limit and one pause after a
     rate limit for all banks, both from facts about the aggregator; the spec says where the values for this route come from.
   - Which `overlap_days` this route needs (§ The day of a transaction of the adapter's SPEC), and what happens when the config has fewer.
   - What is stored of an answer, how `leftOut` counts skipped items, and that no token, account key or text from the bank is in an outcome or an error.

Also in scope:
- The invariants and synthetic examples of both parts, § Config options, § Out of scope with a `Follow-up task:` line for the code of the second part, and `src/ingest/CLAUDE.md`.
- The lines in `src/adapters/sb1/SPEC.md` and `src/consent-command/SPEC.md` that name this spec as still to be written.

Not in this task:
- Code and tests.
- The import command: how it builds the route, reads consents and shows an incomplete answer (`src/import-command`). Its follow-up task may get notes from this spec.
- The balance check on this route, credit cards, and the runbook.
- Any change to the adapter, to the functions of the consent command, or to what ADR 0019 or ADR 0024 decides.

## Acceptance criteria (copied from the approved SPEC section)
From `src/ingest/SPEC.md`, which has the full rules and the examples. Each part is built by its own task.

Part 1, § Incomplete answer (examples PX1 to PX8), built by T182:

- [ ] PA1 **Types.** `incomplete` is an optional `readonly string[]` in the result of `BankRoute.parseTransactions` and in the kind `imported` of `ImportOutcome`.
      `createEnableBankingRoute` still gives exactly the keys `batch` and `leftOut`, and the outcome of a complete answer has exactly the keys it had. `index.ts` exports
      no new name.
- [ ] PA2 **Import.** After `importStored` of an incomplete answer, the records equal `applyPlan` of the earlier records and the plan of the batch with
      `pendingComplete` false; the events are those of that plan, each with `today`; the balance is saved; both pointers are null; `importedTo` and every other field
      of the state are unchanged; the raw response is still stored. The outcome has the four counts and the reasons in the order of the route. All of it is one commit.
- [ ] PA3 **Nothing vanishes.** A stored pending record that an incomplete batch leaves out stays `pending` without an event `pending-vanished`, also when the batch has
      `pendingComplete` true. With the same batch and no reason it becomes `vanished`.
- [ ] PA4 **Empty list.** With `incomplete` `[]` the import does the same as without the key: `importedTo` moves, `pendingComplete` counts, and the outcome has no
      key `incomplete`.
- [ ] PA5 **First import.** With `importedTo` null an incomplete answer leaves it null: `storedImportedTo` gives null, and `storedImportProgress` gives `never-imported` with
      the day of the attempt. A complete answer after it gives `imported` with its `window.to`.
- [ ] PA6 **Failures.** An incomplete answer whose plan gives an `IngestError`, whose batch is for another account, or whose commit fails with `storage` or with three
      conflicts, has the same outcome and leaves the same stored data as without the reasons: `failed`, no key `incomplete`, and the pointer stays. After one
      conflict it is imported as in PA2.
- [ ] PA7 **Leftover.** When the process ends between the raw commit and the import of an incomplete answer, the next run imports it without a request: `retried` has
      the reasons, `importedTo` stays, and the pointer is null. In the run after that, `retried` is null.
- [ ] PA8 **Next window.** In a run, the fetch after an incomplete answer has the same `from` as the one before it when `importedTo` is not null, also after several of
      them on different days, and `to` is its own day. When `importedTo` is null, `from` is `firstFetchDays` before the day of the fetch.
- [ ] PA9 **Complete after incomplete.** A complete answer with the items of the incomplete ones and more adds only the missing ones and moves `importedTo` to its
      `window.to`, also with look-alikes on one day (PX4). The balance of each response is saved for its own day.
- [ ] PA10 **Late response.** A late incomplete response is stored and not imported. When the newer response was incomplete and the late one is complete, the late one is
      not imported either, `importedTo` stays, and the next fetch covers the days of both.
- [ ] PA11 **Secrecy.** With markers in the amounts, texts, ids and raw response of an incomplete answer, no outcome holds one. Of the parser's result only the
      reasons and `leftOut` are in the outcome, beside the counts of the plan.
- [ ] PA12 **Examples and invariants.** PX1 to PX8 pass as tests, property tests check the invariants below, and every fixture carries `"_synthetic": true`. The
      comment on `FetchBatch.window` in `src/core/types.ts` is that of `src/core/SPEC.md`, and nothing else in that file changes.

Part 2, § SB1 route (examples RX1 to RX8), built by the follow-up task "Ingest: route for the SB1 adapter":

- [ ] SX1 **Wiring.** Two links with one account id or one account key, and an `overlapDays` of −1, 1.5 or `NaN`, throw `RangeError` with a message that holds none of the values. `index.ts` also
      exports the function `createSb1Route` and the types `Sb1RouteAccess`, `Sb1RouteAccessError` and `Sb1RouteError`, and no other new name. The boundary test of D18 passes without a
      change to its source checks.
- [ ] SX2 **Overlap.** The cases of RX1 give a route or `overlap-too-short` with the named `needed`. A route has `rules` equal to `ingestRules(profile, ingest)`.
- [ ] SX3 **Request.** `fetchAccount` calls the reader once, with the token, the link of the account and the window, and gives exactly `{ window, pages }` and the body. The result holds neither the
      account id nor the account key. Without a link both parts are `failed` with `invalid-response`, and with `consentId` null `consent-expired`; neither `access` nor the reader is called.
- [ ] SX4 **When a token is asked for.** Making the route, `parseTransactions` and `parseBalance` never call `access`. Several accounts in a row share one call. At `accessTokenUntil` exactly and
      after it the next account gets a new token; one millisecond before it does not. An invalid `accessTokenUntil` and a `now()` that throws give a new token for each account. A token that
      has ended when it arrives is still used for the request that it was asked for.
- [ ] SX5 **Refused token.** Each case of RX2 gives the named result, with the named calls of `access` and of the reader, for the account and for the next one.
- [ ] SX6 **Consent id.** The first call of `access` has `consentId`, and each later one the id of the access that was given last.
- [ ] SX7 **No access.** Each error of the table "Errors of `access`", and one that rejects or throws, gives the named error for both parts, for the first token and for the one after a refusal. The reader
      is not called after it. For every later account of the route both parts have the same error, without a call of `access` or of the reader.
- [ ] SX8 **Errors of the reader.** Each `Sb1ReadError` gives the named error for its part, and the other part is kept. After `rate-limited` in one part or in both, later accounts get `rate-limited`
      with the remembered seconds for both parts, and nothing is called. After each error in a row "goes on", the next account is asked for with the same token.
- [ ] SX9 **Parsing.** The answers of RX3 give the named results. `batch` equals the adapter's, an error is the kind alone, and the keys are `batch` and `leftOut`, with `incomplete` only when
      there is a reason. The same holds for an account without a link and after the route has stopped.
- [ ] SX10 **Secrecy.** With markers as access token, account key and consent id, in every text of an answer, and in an error that `access`, the reader or `now` throws: no error of `fetchAccount` or of
      the parsers, no message, and no `JSON.stringify` or `util.inspect` (with `showHidden` and unlimited depth) of the route holds one. Nothing is written to `console`.
- [ ] SX11 **Access in a run.** RX4 to RX7 give the named outcomes and stored states. No outcome holds a token, an account key, a consent id or a marker from an answer, and no stored state and no
      stored raw response holds a token or an account key.
- [ ] SX12 **Answers in a run, examples and invariants.** RX8 gives the named outcomes and `importedTo`. Every example passes as a test, property tests check the invariants below, and every fixture
      carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** § Incomplete answer (PA1 to PA12, PX1 to PX8) and § SB1 route (SX1 to SX12, RX1 to RX8) in `src/ingest/SPEC.md`, each with its invariants, out of scope and open questions. The lines of the import
  itself that change carry the mark T182. Text in other files that called this spec still to be written is brought in line. Commit: "T181: hand-off spec".
- **Next step:** the spec gate. After the merge T182 (part 1), then a new task "Ingest: route for the SB1 adapter" for the code of part 2.
- **Failing checks:** `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync`, known to fail in the AI sandbox only; the other 18574 pass. Types, lint, the format check, `test:tools`, `fixtures:check`,
  `public:check` and `secrets:scan` pass. `test:golden` was not run on its own.
- **Files changed:** `src/ingest/SPEC.md`, `src/ingest/CLAUDE.md`, `src/core/SPEC.md`, `src/adapters/sb1/SPEC.md`, `src/consent-command/SPEC.md`, `src/alerts/SPEC.md`, `src/import-command/SPEC.md`,
  `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The two parts are split because an incomplete answer changes approved text of the import itself, for every route, while the SB1 route only adds a function. Each stays small enough for one task. [U]
- The spec needs only approved sections of the adapter and the consent command, so it does not wait for the code of T180. [V] (read in `src/adapters/sb1/SPEC.md` § Out of scope)
- `src/ingest` may not import the consent command: only the import and alert commands may. So the access token comes in as a function whose type ingest declares itself. [V] (read in `src/consent-command/CLAUDE.md`)
- Recommended for the outcome of an incomplete answer: an addition that leaves the present outcome of a complete one as it is, so that as few approved tests as possible change. [U]
- The number of requests is about 60 an hour for each API [L] (fact `sb1.personal_client.api.request_limits`). Whether calls without the user are allowed is unknown [?]. Recommended: the spec takes the lower of what
  the quota allows and what the aggregator route may do, and leaves the question about automatic calls to a check by hand of the agreement before the first use. [U]
- If the spec phase finds that a needed rule contradicts an accepted ADR, it stops with an `OWNER:` line and does not change the ADR. [U]
- The risk is security, because this part handles the access token and what may be stored or shown. The rules for amounts hold too. [U]
- No new dependency is needed. [L]

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- 12 criteria for each part, 24 in all. No further split, because each part has its own code task. [U]
- Incomplete answer: one optional key `incomplete` with kind names, in the result of the parser and in the outcome. No approved test changes. [V] (looked up in the tests that use the types)
- `pendingTransactions` becomes null after an incomplete answer: the response is used up, and only a new fetch can bring what is missing. The stored state keeps its form. [U]
- `importStored` treats `pendingComplete` as false for an incomplete answer, also when a route says true, so that a mistake in a route cannot make items vanish. [U]
- First import: while `importedTo` is null, the start of the window moves with the day of the fetch, so the oldest days can fall off. Accepted, because a fix needs a new field in the stored state;
  a higher `ingest.fetch.first_fetch_days` is the way out. [U]
- An item that can never be read keeps every later answer incomplete, because the first day of the window does not move. This follows from approved rules. [V] (read in § Which dates and in
  `src/adapters/sb1/SPEC.md` § What the parser says of an incomplete answer) It is written down as a limit with a follow-up spec task, not solved here. [U]
- The overlap must be at least 1 and at least the match window of the bank. A lower one refuses the bank for the run and does not only warn, because bookings would be left out for good. [U]
- A refused access token gets one new token and one more try for each account. When the new one is refused too, the outcome is `failed` and not `consent-expired`, which would block a valid access until a
  new login. [U]
- After an error of the access, a second refusal or a rate limit the route sends nothing more for that bank in that run. [U]
- One daily limit and one pause for all banks, from the facts about the aggregator. A limit of its own for this route would have no effect, because the sync times are shared. `ImportRunInput` does not change. [U]
- `busy` can cost an account one sync time when two runs overlap, because the attempt is saved before the route is called (ADR 0019). Accepted. [U]
- No new fact: the open points are covered by `sb1.personal_client.api.request_limits` or are checked by hand. No ADR is changed or needed. [U]

## Before first use
- By the user of the app, outside this repository: read in the agreement for the API whether automatic calls without the user are allowed. Only the rule is reported.
