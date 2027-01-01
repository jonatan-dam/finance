---
id: T204
title: "Ingest: tell the SB1 reader how long the answers for other accounts were"
module: ingest
type: feature
risk: security
spec: src/ingest/SPEC.md#sb1-others
allow_deps: false
depends_on: [T201, T203]
paths: []
created: 2027-01-01
source: roadmap G10
---
## Goal
Build `src/ingest/SPEC.md` § Numbers of other accounts (in § SB1 route), as T203 specified it. Today the route passes no `othersMost` and does not use `requests`, so an account with few items, and none older, stays `not-shown` at every
fetch: its imported day stands still. Afterwards the route passes the longest answer for another account of the bank in the same run, so a close list can be shown to be whole. It also acts on the error of the extra request: it forgets a
token that was refused there, and stops after a rate limit there.

In scope:
- The code in `src/ingest/sb1-route.ts`.
- OM1 to OM10, the examples OX1 to OX8, and a property test for each invariant of the section. The tests of OM9 are in `src/import-command`.
- The approved tests and helpers in the first table of § Approved text and tests that change for other accounts, and no others. What the section lists under "These stay as they are" has to pass unchanged.
- The text that says that this part is not built yet: the mark T203 and the follow-up lines in `src/ingest/SPEC.md`, `src/adapters/sb1/SPEC.md` and `src/import-command/SPEC.md`, and "not built yet" in `src/ingest/CLAUDE.md`. The spec phase
  does this, because the later phases may not write them.

Not in this task:
- `docs/runbooks/sb1-personal-client.md`. T205 changes it.
- Any change to the code of `src/adapters/sb1` or `src/import-command`.
- The order of a run, a second request for an account in one run, and a number that is kept for a later run.
- Dividing a window (T206), and an item that can never be read.

## Acceptance criteria (copied from the approved SPEC section)
From `src/ingest/SPEC.md` § SB1 route, Numbers of other accounts.

- [ ] OM1 **Request.** Every call of the reader has exactly the keys `accessToken`, `link`, `window` and `othersMost`. OX1 gives the named values. An account never gets its own number, also when it is asked for again on the same
      route: after the numbers 100 for `acc-001` and 2 for `acc-002`, a second request for `acc-001` has `othersMost` 2.
- [ ] OM2 **What counts.** OX2 gives the named values. After a reader that rejects or throws, the next account gets the `othersMost` that it would have got without that account. A number counts beside each error of the balance
      and beside each `stoppedBy` after which the route goes on.
- [ ] OM3 **Second call.** OX3 gives the named values: both calls of an account have the same `othersMost`, and the number of the second answer counts for later accounts.
- [ ] OM4 **Extra request refused.** OX4 gives the named result and calls. When the answer with this `stoppedBy` is the second one of the account, both parts are kept too, nothing is asked for a third time, the route does not
      stop, and the next account gets a new token.
- [ ] OM5 **Extra request limited.** OX5 gives the named outcomes, calls and `pausedUntil`. With `retryAfterSeconds` null, both parts of a later account are `rate-limited` with null. A later account without a link still gets
      `invalid-response`.
- [ ] OM6 **Other errors of it.** For each other kind of `Sb1ReadError` as `stoppedBy`, and for null, both parts are as they arrived, and the next account is asked for with the same token.
- [ ] OM7 **One run, one bank.** A new route passes null for its first account, whatever numbers earlier routes got. Two routes that are used in turns never pass each other's numbers.
- [ ] OM8 **Leftover.** For each text of OX6, `parseTransactions` gives the same on a new route, on one that has numbers, and on one that has stopped. In a run, a leftover with the second text of OX6 is imported as complete, without a
      call, and `importedTo` is then the last day of its window.
- [ ] OM9 **In the import command.** With the real reader and the fake bank of `src/import-command/SPEC.md` § Banks on the SB1 route, OX7 and OX8 give the named lines, requests, stored numbers and exit codes.
- [ ] OM10 **Secrecy, examples and invariants.** With the number 987654321 in each answer, and with each kind of error as `stoppedBy`, no error, outcome or stored fetch state holds that number, and neither does `JSON.stringify` or
      `util.inspect` (with `showHidden` and unlimited depth) of the route. No outcome of the account whose `stoppedBy` has the error names it. Every example passes as a test, property tests check the invariants below, and every fixture
      carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement, done. The three steps of `docs/tasks/T204-plan.md` are built, without a deviation.
- **Done:** "T204: pass the longest answer for other accounts to the SB1 reader" (step 1) and "T204: act on the error of the extra request in the SB1 route" (step 2). Step 3 was the full check.
- **Next step:** the code review and the security pass of the branch.
- **Failing checks:** the parts of `pnpm check` were run one by one, because it stops at its first failure. All pass, except two that fail in the AI sandbox:
  - `pnpm test`: the 9 known tests of B11 and B14 in `src/actual-sync`. All 347 tests of `src/ingest/sb1-route` and `src/import-command/run.sb1` pass.
  - `pnpm format:check`: the only error is that `.mcp.json`, a placeholder of the sandbox that is not in the repository, cannot be read. `biome ci src tests fixtures` passes.
- **Files changed in the implement phase:** `src/ingest/sb1-route.ts`, `docs/STATUS.md`, this file.

From the tests phase. Proof: 107 tests in 7 files pass with the throwaway implementation. Shown to fail: 57 on the stubs, 28 on 17 deliberate faults, 0 by the type check only. Not checked (names that existed before): 22. Slow (over 1 s): none.

- **New tests:**
  - `src/ingest/sb1-route.others.test.ts`: OM1 to OM7 with OX1 to OX4, and the parser of OM8 with OX6.
  - `src/ingest/sb1-route.others-run.test.ts`: OM5 in a run (OX5), the leftover of OM8, the secrecy of OM10, and the stored text of a later account.
  - `src/ingest/sb1-route.others-properties.test.ts`: OM10, the last two invariants, with the real reader and parser on a fake bank.
  - `src/import-command/run.sb1.others.test.ts`: OM9 with OX7 and OX8.
- **Changed tests**, all in the first table of § Approved text and tests that change for other accounts:
  - `src/ingest/sb1-route.request.test.ts` (SX3) and `src/ingest/sb1-route.run.test.ts` (RX4): the lists of requests have `othersMost`.
  - `src/ingest/sb1-route.properties.test.ts`: an answer can have a number and a `stoppedBy`, and there is a third account. The checks on refused tokens and on the stop count the extra request (the second and third invariant). One test is
    new: OM10, the first invariant. The test on refused tokens has 2000 runs in place of 200, and counts that a token that was refused at the extra request had not ended yet: with 200 runs it did not notice a route that sends it again.
  - `tests/helpers/sb1-route.ts`: the option `requests` of an answer, and the third link. The other helpers of the table did not need a change.
- **Stubs:** none. No signature, exported name or fixture changes.
- **Checks of the tests phase:** in the proof, lint and all other tests hold. `pnpm typecheck`, `pnpm fixtures:check` and `biome ci src tests fixtures` pass. `pnpm format:check` for the whole tree fails in the AI sandbox; the
  cause was not looked at.
- **For an unattended session:** the guard takes `=>` in a shell here-document for a write, and a script of one's own in `.scratch/` is not allowed to run. Use the Write and Edit tools, and `pnpm test:prove` to run the tests with the code.
- **Files changed in the tests phase:** the seven test files above, `tests/helpers/sb1-route.ts`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The criteria are OM1 to OM10 of the section. The spec phase writes no new rule, unless the section has a gap. [U]
- One limit for all accounts of a bank stays an assumption (A1 in `src/adapters/sb1/SPEC.md` § Cut lists). If it is wrong, a close list that was cut can count as complete. No test can show it for the bank. [U]
- The risk is security: the route holds the access token and decides when the app stops asking the bank. [U]
- No new dependency, outside host, config option, stored field or exported name is expected. [L]

Decided in the spec phase, which ran unattended:

- The section has no gap, so its rules stay as T203 wrote them. Ten criteria, so the task is not split. [U]
- The SPECs now describe the route as built by T204, as T201 did for its section. Until the code of this task is there, that text is ahead of the code on this branch only. [U]
- The two lines `Follow-up task:` in § Out of scope of the SB1 route are replaced, because T204 and T205 have task files. [U]
- The two rules of T201 that `docs/STATUS.md` keeps for a later spec phase of `src/adapters/sb1/SPEC.md` are not added here: they are outside the goal of this task. T206 is the next task that changes that SPEC. [U]

Decided in the tests phase, which ran unattended:

- In the property tests with the stand-in, an answer has a `stoppedBy` only where the reader can give one: the transactions arrived with at least one item, and the balance was not refused or limited. Its kind can be any, as in the table. [U]
- The third link is in the helper and not in `fixtures/ingest/sb1-route.json`, because the section says that no fixture changes. [U]

## Before first use
- By the user of the app, with their own access and outside this repository: the comparison of one month with the bank in `docs/runbooks/sb1-personal-client.md` § Checks by hand, also for an account with few items.
  Only the rule is reported, never the data.
