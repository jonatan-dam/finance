---
id: T201
title: "SB1 adapter: lists of transactions without the row limit"
module: adapters/sb1
type: feature
risk: security
spec: src/adapters/sb1/SPEC.md#cut-lists
allow_deps: false
depends_on: [T189, T190]
paths: []
created: 2027-01-01
source: roadmap G10
---
## Goal
Build `src/adapters/sb1/SPEC.md` § Cut lists, as T190 specified it. Today `give` starts no login and the import sends nothing for a bank with the adapter `sb1`, because the fact `sb1.personal_client.api.row_limit` is unknown [?].
Afterwards neither reads that fact: the reader sends no `rowLimit`, asks at most once more for a longer period, and the parser says `not-shown` for a list that was not shown to be whole. Such a list is incomplete, so its items are
imported and the imported day stays.

In scope:
- The code in `src/adapters/sb1`, and in `src/consent-command` where `sb1ReaderOptions` reads the facts.
- CL1 to CL10, the examples C1 to C8, and a property test for each invariant of the section.
- The approved tests, helpers and fixtures in the table "Approved tests that change", and no others. What the section lists under "These stay as they are" has to pass unchanged.
- The places in the table "Approved text that changes", in every SPEC and `CLAUDE.md` that it names, and the notes marked T190 that point to this task. The spec phase does this, because the later phases may not write them.

Not in this task:
- `docs/runbooks/sb1-personal-client.md`. T202 changes it.
- Any change to the code of `src/ingest` or `src/import-command`. The route passes no `othersMost` and does not use `requests` yet; T203 specifies that.
- Dividing a window, and an item that can never be read.
- The facts in `data/facts.json`.
- Any request to the bank.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] CL1 **Options and request.** `Sb1ReaderOptions` has no `rowLimit`, and no request has a parameter of that name; a `transactionsRequest` with one is still refused. With an `othersMost` of −1, 1.5 or `NaN`, `fetchAccount` rejects with a `RangeError` and sends nothing, also with an empty token.
- [ ] CL2 **Order.** `fetchAccount` sends the first list, the balance, and then at most the longer period, from 366 days before `from` to `to`.
- [ ] CL3 **No extra request** is sent for an empty list; a close list below `othersMost`; a list with errors; a body without a list `transactions`; a first list that failed; a balance with `access-refused` or `rate-limited`; a `from` before `0001-01-01`; and when the first list needed as many requests as one call may send (C7).
- [ ] CL4 **Faults.** For each error of a `GET`, and for an answer that is not JSON, has no list or has errors, the longer period is sent once, the first list and the balance stay as they were, `longer` is null, and `stoppedBy` is as in § Requests (null after a `client-error`).
- [ ] CL5 **Stored text.** `pages` has exactly the one text of § What is stored for a cut list, with the body unchanged. No item of the longer period is in the result. `requests` has the right numbers.
- [ ] CL6 **Parser, shape.** Each other form named in § What the parser gives, and a text of the old form, gives "shape". For any text the parser gives a result and never throws.
- [ ] CL7 **Parser, complete or not.** C1 to C8 give the named `incomplete`. An answer has `not-shown` exactly when it has no errors and its list is not whole. `pendingComplete` is false for every incomplete answer.
- [ ] CL8 **Facts.** With `api.row_limit` unknown, missing or of a wrong form, `sb1ReaderOptions` gives the options (Q5 and Q6, as changed below), `give` shows an address, and the import sends its requests. Each of the four facts that are still needed gives an error as before (SL14, as changed below).
- [ ] CL9 **Secrecy and wiring.** SF11 holds for the extra request, whose `op` is "transactions". `index.ts` also exports the type `Sb1RequestCount` and no other new name.
- [ ] CL10 **Invariants.** Property tests check all invariants below. Every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement, in progress. Steps 1 to 5 of the plan are done; step 6 (the full check) is left.
- **Done:** "T201: shared rules for days and whole lists", "T201: parser reads the new stored form and says not-shown", "T201: getBody also gives the number of requests", "T201: reader and facts without the row limit, new stored text",
  "T201: one request for a longer period shows that a list is whole".
- **Next step:** step 6 of the plan: run every part of `pnpm check` one by one (also the whole of `pnpm test` and `pnpm lint`), check with `git diff 4e18761 --stat` that no test, helper, fixture, SPEC or `CLAUDE.md` changed, and search `src` for the row
  limit. Then tick the acceptance criteria and bring `docs/STATUS.md` up to date: it still says "plan gate next" for this task, because this session ran out of turns.
- **Failing checks:** none known, but the full `pnpm check` was not run. These pass: `pnpm typecheck`; ESLint for `src/adapters/sb1` and `src/ingest/sb1-route.ts`; Biome for `src/adapters/sb1`, `src/ingest` and `src/consent-command`; all 1441 tests of
  `src/adapters/sb1`; 362 tests of the SB1 route in `src/ingest`, `src/import-command` and `src/reconcile`; 140 tests of the reader options and `give` in `src/consent-command` (run before step 5).
- **For an unattended session:** the turn budget counts every tool call, also those that run at the same time. Shell variables such as `$D` and `PIPESTATUS`, and redirects to files, are refused.
- **Files changed in the implement phase:** in `src/adapters/sb1`: `cut-list.ts` (new), `day.ts`, `parse.ts`, `get-request.ts`, `reader-options.ts`, `reader.ts`, `types.ts`; `src/consent-command/sb1-reader-options.ts`; `src/ingest/sb1-route.ts` (types only); this file.

SPEC-QUESTION: What does the reader do with a first list that is JSON, but nested so deeply that the days of its items cannot be read? Recommended: judge it by its errors and its number, and call it not close. At most one request is
  spent for nothing, because the parser refuses that text with "json". No test has this case.

**State of the tests phase, for reference:** done. The tests and stubs are written and proven ("T201: hand-off tests, first part" and "T201: hand-off tests, cut lists, consent and import").

Proof: 952 tests in 30 files pass with the throwaway implementation. Shown to fail: 645 on the stubs, 80 on 43 deliberate faults, 9 by the type check only. Not checked (names that existed before): 218. Slow (over 1 s): one test that
existed before, in `src/import-command/run.sb1.properties.test.ts` (1.1 s; it has a time limit of its own).

- **New tests:**
  - `src/adapters/sb1/sb1.cut-lists.types.test.ts`: CL1 and CL9, the types.
  - `src/adapters/sb1/sb1.cut-lists.requests.test.ts`: CL1 (`othersMost`, no `rowLimit`), CL2, CL3 with the nearest cases that do send the request, CL4, CL5.
  - `src/adapters/sb1/sb1.cut-lists.examples.test.ts`: CL7, with C1 to C8 on a fake server, and close lists with `others` in the parser.
  - `src/adapters/sb1/sb1.cut-lists.properties.test.ts`: CL10, the four invariants, on the fake server of `tests/helpers/sb1-cut-lists.ts`.
  - `src/consent-command/sb1-give.row-limit.test.ts`: CL8, `give`.
- **Changed tests**, all by the table "Approved tests that change":
  - `src/adapters/sb1`: `sb1.parse.shape` (SP1, CL6), `.batch` and `.properties` (SP7, CL7), `.secrets` (SP11), `.types`; `sb1.reader.options` (SF1), `.requests` (SF2, SF3), `.stored` (SF6, SF8, CL5), `.errors` (SF9, SF10), `.properties`
    (SF10 and the invariants of fetching), `.secrets` (SF11, CL9), `.types`; `sb1.wiring` (SP11, CL9).
  - `src/consent-command/sb1-reader-options` (SL14, Q1, Q5, Q6, CL8). W14 comes from `tests/helpers/consent-sb1-give.ts`.
  - `src/import-command`: `run.sb1.examples` (IX1 to IX12; IX4 is CL8), `.import` (IB2, IB3, IB8), `.codes` (IB9), `.two-banks` (IB3 to IB5, IB9), `.problems` (IB4), `.properties`; `output.sb1` (IB8).
  - `src/ingest/sb1-route`: `.parse` (SX9), `.secrets` (SX10), `.run` (SX11, SX12), `.request`: the days in the stored text.

SPEC-QUESTION: § Types of cut lists makes `requests` a required member of `AccountFetch`, and also says that the code of the route in `src/ingest` does not change. `src/ingest/sb1-route.ts` builds a value of that type without the
  member, so it does not compile then. May its type annotations change? Recommended: yes, only the annotations (the two parts as `Pick<AccountFetch, "transactions" | "balance">`), and nothing that runs.

SPEC-QUESTION: What is `stoppedBy` when the answer for the longer period has errors and also no list `transactions`? § Requests names both `invalid-response` and null. Recommended: null, because the errors come first. No test has this case.

- **Checks of the tests phase:** `pnpm typecheck`, `pnpm lint`, `fixtures:check`, `secrets:scan` and `public:check` pass. The new tests fail on the stubs, as meant, so `pnpm test` fails until the code is there. In the proof, no other test fails
  because of the change, also none of T189. `pnpm format:check` was clean for `src`, `tests` and `fixtures`; for the whole tree it stops at a placeholder file of the AI sandbox.
- **Files changed in the tests phase:** the test files above; `src/adapters/sb1/types.ts` and `index.ts`; `fixtures/adapters/sb1/fetching.json`, `fixtures/consent-command/sb1.json`; in `tests/helpers`: `sb1-cut-lists.ts` (new), `sb1-reader.ts`,
  `sb1-parse.ts`, `sb1-route.ts`, `consent-sb1.ts`, `consent-sb1-give.ts`, `import-command.ts`, `import-command-sb1.ts`.
- **For an unattended session:** a shell command that changes folder and then reads a file is denied. Use paths from the root of the repository, without `cd`, and the Edit tool for changes.
- **State of the spec phase, for reference:** done.
- **Repair after round 1 (S8):** "Decisions and assumptions" now names every approved criterion that was changed or loosened, each with its reason. No SPEC changed in this session ("T201: hand-off spec, reasons for loosened criteria").
- **Done:** every row of the table "Approved text that changes" is carried out, except the runbook in the last row (T202). The first session ("T201: hand-off spec") changed the SPECs of `src/adapters/sb1`, `src/consent-command` and
  `src/reconcile`. The second ("T201: hand-off spec, second part") changed those of `src/import-command` and `src/ingest`, copied CL1 to CL10 above, and corrected `docs/STATUS.md`. A search of all SPECs and `CLAUDE.md` files finds the
  row limit only where it is meant: as a fact that is not read, as a parameter that is refused, as the old form, and in PX4.
- **Checks of the spec phase:** in its last session only this file changed, and `pnpm check:fast`, `public:check` and `secrets:scan` pass. The full run is that of the second session: `pnpm check` stops at `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync` fail, which `docs/STATUS.md` lists as failing in the AI sandbox only; the other 19968 pass. Types, lint and format pass. The steps
  after it were run one by one and pass: `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`.
- **Files changed:** `src/adapters/sb1/SPEC.md`, `src/adapters/sb1/CLAUDE.md`, `src/consent-command/SPEC.md`, `src/reconcile/SPEC.md`, `src/import-command/SPEC.md`, `src/ingest/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Plan: the type annotations in `src/ingest/sb1-route.ts` change, and nothing that runs. Without that the required member `requests` does not compile. The plan takes the recommended answer of each SPEC-QUESTION. [U]
- Plan: the reader and the parser judge a list with the same function, in the new internal file `src/adapters/sb1/cut-list.ts`. The parser still works the verdict out from the stored text alone. [U]
- The stubs in `types.ts` are wider than the SPEC, because the code that the tests phase may not change has to compile: `rowLimit` and "row-limit" are still there, and `requests` is optional. The code task removes the first two and makes
  the third required. `sb1.cut-lists.types.test.ts` reads the text of `types.ts` and fails until then. [U]
- Gap closed: a wrong `othersMost` makes `fetchAccount` reject with a `RangeError` before its other checks, and the error holds no value of the call. The section said only "gives `RangeError`". [U]
- Gap closed: no longer period is asked for when `from` is before `0001-01-01`, because the day 366 days earlier could not be written as `YYYY-MM-DD`. The list then stays `not-shown`. [U]
- `longer` and `others` are safe integers, as the row limit was in the old form. [U]
- The criteria are CL1 to CL10 of the section. The spec phase writes no new rule, unless the section has a gap. [U]
- **Approved criteria that were changed or loosened, each with its reason.** Except for the gaps in CL1 and CL3, each follows from the table "Approved text that changes" of § Cut lists. What makes up for
  all of them: a list that was not shown to be whole is `not-shown`, never complete (CL7). [U]
  - SF1 with G1, loosened: `rowLimit` 0 and 1.5 give no `RangeError` any more. Reason: the option is gone, so there is no value to refuse. A `transactionsRequest` with `&rowLimit=9` is still refused.
  - SF2 with G2, loosened: "exactly the two requests" holds only for an empty list, and they have no `&rowLimit=`. Reason: a list with items is shown to be whole by one request for a longer period, and no value of
    `rowLimit` is known to work. CL2 and CL3 say exactly when the third request is sent and when not.
  - SF6 with G6, loosened: the case of a body with `rowLimit` items or more is gone, and the stored text has another form. Reason: without the option no number of items is a special case. The body is still
    stored unchanged for any number of items (CL5), and CL7 judges the list.
  - SF10 and the last invariant of fetching, loosened: with `maxRetries` 0 up to 2 requests for transactions are sent, not 1. Reason: the extra request takes the place of an unused retry, and with 0 there is
    none, so no list with items could ever be shown to be whole without it. It is sent once and never again. With `maxRetries` of at least 1, and for the balance and `listAccounts`, the limit is as before.
  - SF11, changed but not loosened: the extra request has a log entry of its own, with `op` "transactions" and `attempt` 1. Reason: there is one entry per request, and its four keys and the secrecy stay (CL9).
  - SF12 and SP11, and LT12 read with them, loosened: `index.ts` exports one more type, `Sb1RequestCount`. Reason: it is the type of the new member `requests` of `AccountFetch`, which a caller has to be able to
    name. It holds numbers and an error only, and CL9 allows no other new name.
  - CL1, changed but not loosened: it now says how the `RangeError` comes, also with an empty token. Reason: the first gap above.
  - CL3, one more case without the extra request: a `from` before `0001-01-01`. Reason: the second gap above. The list stays incomplete then.
  - SP1 with P1, changed: the old form and a wrong `longer` give "shape", in place of a wrong `rowLimit`. Reason: the stored text has another form. CL6 refuses every other form, so this is not weaker.
  - SP7 with P7, the first invariant of parsing, and SX9 with RX3, changed: `not-shown` in place of `row-limit`, and the case with all three reasons is two cases with two reasons each. Reason: an answer with errors is not judged for a cut, because A2
    says nothing about it. It stays incomplete with `errors`.
  - SL14 with Q1, Q5 and Q6, loosened: four needed facts in place of five, so a row limit that is unknown, missing or of a wrong form is no error any more, and Q1 has no `rowLimit`. Reason: the fact was needed only
    to notice a cut list, and that is now done without it. The other four give the same errors as before.
  - SL11 with W14, changed: its example uses `api.base_url`. Reason: an unknown row limit stops no login any more, and the check of a needed fact stays with a fact that is still needed.
  - IB4 with IX3 and IX4, loosened: an unknown row limit is no problem of the bank any more, so IX4 is a usual import with exit code 0, and the reader needs four facts. Reason: the same as for SL14. IX3 still shows
    the line and exit code 2 for an unknown fact, and a list that may be cut gives `not-shown` and exit code 2.
  - IB3, its text unchanged but one result changed: with `max_retries` 1 and a 503 for the first list, the account is `not-shown` and the exit code 2. Reason: the retry has used the only request that was left (C7). This is the
    safe side: it is never called complete without being shown.
  - IB3, IB7, IB8 and IB10 with IX1, IX5, IX6, IX11 and IX12, changed but not loosened: one more call line for an account with items, none when its answer has errors (IX6), and the stored text of IX11 in the new form. Reason: the
    extra request and the new form. The results and exit codes stay.
  - The longest time after a stop signal and the quota table, no criteria, loosened for `max_retries` 0 only: one `request_timeout_ms` more, and 2 × *n* or 3 × *n* requests for transactions. Reason: that of SF10.
- The SPEC says that the runbook is in the `paths` of this task. Only a chore can have paths, so the runbook is T202, and the spec phase corrects that line. [V] (rules for new task files, read on 2027-01-01)
- The section names tests of T189 as tests that stay. When one of them fails, this task stops and reports it, as the section says. [V] (read there on 2027-01-01)
- `src/import-command/SPEC.md` has a new open question in place of the one about the two facts: an account that stays `not-shown` gives exit code 2 at every fetch. That follows from the approved rules, so it is accepted and no new rule. [U]
- The time in DP9 of `src/deployment/SPEC.md` is unchanged, because its test reads the example config, where `max_retries` is 2. Only with 0 is one `request_timeout_ms` added. [V] (read there on 2027-01-01)
- The server's single limit for all requests, and a cut by number only (A1 and A2), stay assumptions. No test can show them for the bank. [U]
- The risk is security, because the task changes requests to the bank and the form of stored answers. The rules for money hold too. [U]
- No new dependency, outside host, config option or stored field is expected. [L]

## Before first use
- By the user of the app, with their own access and outside this repository: compare one month of a busy account with the bank by hand, to see that no item is missing from a list that counted as complete. Only the rule is
  reported, never the data.
