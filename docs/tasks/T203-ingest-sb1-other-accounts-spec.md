---
id: T203
title: "Ingest: tell the SB1 reader how long the answers for other accounts were (spec)"
module: ingest
type: spec-only
risk: security
spec: src/ingest/SPEC.md#sb1-route
allow_deps: false
depends_on: [T201]
paths: []
created: 2027-01-01
source: roadmap G10
---
## Goal
Specify in `src/ingest/SPEC.md` § SB1 route how the route passes `othersMost` to the reader and uses the `requests` that it gives back (`src/adapters/sb1/SPEC.md` § Types of cut lists, built by T201). Without it an account with few
items, and none older, stays `not-shown`: its imported day stands still, and the alert "import stopped" can follow although nothing is missing. Roadmap G10 needs it, because such an account is then not imported like one at the
aggregator. It is the second follow-up in `src/adapters/sb1/SPEC.md` § Out of scope of cut lists. No code.

In scope:
- **Which number is passed.** `othersMost` is the highest `most` of the other accounts of the bank in the same run, and null when there is none. What counts when a refused token leads to a second call for the same account. The
  number of an account is never used for that account itself.
- **The order of the accounts.** The first account of a run has no other account before it. The spec says whether a quiet account that always comes first can stay `not-shown`, and whether anything is done about it. The order of a
  run (§ Order of a run) changes only when the spec shows that it must.
- **What the route does with `requests.stoppedBy`**, for each error of the reader: whether the route stops, forgets the token or goes on, and what the next account gets. The notes in § Out of scope of cut lists suggest to stop at
  once after `rate-limited`; they are not approved, and the spec checks them.
- **Quota.** The table in § Quota still holds, with numbers for the changed cases.
- **Leftovers.** A stored answer is judged later by the `others` in its text. The spec says that this needs nothing from the run that imports it.
- **What is stored and shown.** The numbers live in memory for one run. No new stored field, and no number in an outcome, an error or a message.
- The assumption that one limit holds for all accounts of a bank (A1 there) [U], and that a wrong assumption can make a cut list count as complete only for a close list.
- The approved text and tests that become wrong, each named with its file, in `src/ingest`, `src/import-command` and `src/adapters/sb1`, with their helpers and fixtures.
- Acceptance criteria for one code task, at most 12, with invariants and synthetic examples, and a `Follow-up task:` line for that task in § Out of scope of the SB1 route.

Not in this task:
- Code and tests.
- Any change to what the reader or the parser of the adapter does (CL1 to CL10).
- Dividing the window of a cut list, which is the next follow-up there and needs the fact `sb1.personal_client.api.requests_per_hour` [?].
- An answer that never becomes complete, and the first day from which the records are complete (§ Out of scope of an incomplete answer).
- Keeping a number from an earlier run, which would need a new stored field.

## Acceptance criteria (copied from the approved SPEC section)
From `src/ingest/SPEC.md` § SB1 route, Numbers of other accounts. The code task after this one builds them.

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
- **Phase and state:** spec phase done; it waits for the spec gate.
- **Done:** `src/ingest/SPEC.md` § Numbers of other accounts (in § SB1 route): which number is passed, the order of the accounts, the error of the extra request, the quota, leftovers, what is stored and shown, OM1 to OM10, five
  invariants, OX1 to OX8, and the approved text and tests that change. The text that it makes wrong is changed in the three SPECs and in `src/ingest/CLAUDE.md` ("T203: hand-off spec").
- **Next step:** the spec gate. After the merge, a task file for each of the two lines `Follow-up task:` at the top of § Out of scope of the SB1 route: first the code, then the runbook.
- **Failing checks:** none. `pnpm public:check` passes. The tests were not run, because no code changed.
- **Files changed:** `src/ingest/SPEC.md`, `src/ingest/CLAUDE.md`, `src/adapters/sb1/SPEC.md`, `src/import-command/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The route is the right place to keep the number, because it lives for one run and is called for one account at a time. [L]
- The list of accounts of a bank is not asked for more often, and no extra request is added by this part. [U]
- The task waits for T201, so that the spec can be checked against the code of the reader. [U]
- The risk is security, as for the earlier specs of this route: it holds the access token and decides when the app stops asking the bank. [U]
- No new dependency, outside host, config option or stored field is expected. If the spec phase finds that a decision of the owner is needed, it stops with an `OWNER:` line. [U]

Decided in the spec phase, which ran unattended:

- No decision of the owner was needed: no dependency, host, stored field, config option or ADR changes. [U]
- Ten criteria, so the code is one task. The runbook is a task of its own, because a feature task may not write it. [U]
- The route always passes `othersMost`, null without a number. So the shape of the request is always the same; three approved checks compare the whole request and get the member. [U]
- The second answer of an account gives its number. The reader gives no number with a refused first list, so nothing is lost. [L: read in `src/adapters/sb1/reader.ts`]
- The order of a run stays. A quiet account that comes before every busier one can stay `not-shown`; the user of the app can put the busiest account of a bank first in the config. Asking twice, keeping an answer back, importing later and
  sorting by an earlier number were looked at and rejected, each with its reason in the SPEC. [U]
- A list that is not close gains nothing from another account, so part of the quiet accounts waits for the follow-up about dividing a window. [L]
- `access-refused` at the extra request: the route forgets the token. The approved invariant "never a token that the bank has refused" asks for it; since T201 the route does not know of this refusal. [L]
- `rate-limited` at the extra request: the route stops at once, as after every other 429. The price is the balance of the next account in that run. The suggestion in the notes of T190 was checked against going on, which sends one more request
  against a limit that is reached. [U]
- The account whose extra request got the 429 is not paused, because its own parts arrived. [U]
- Text that holds only after the code task has the mark T203 in the SPECs, as T181 did for T182. [U]
