---
id: T190
title: "SB1 adapter: notice a cut list without the row limit (spec)"
module: adapters/sb1
type: spec-only
risk: security
spec: src/adapters/sb1/SPEC.md#cut-lists
allow_deps: false
depends_on: [T184, T186, T188]
paths: []
created: 2026-12-31
source: roadmap G10
---
## Goal
Specify in `src/adapters/sb1/SPEC.md` how the app finds out whether a list of transactions was cut, without the fact `sb1.personal_client.api.row_limit`. The documentation gives no value for it (read by hand 2026-12-31),
and while it is unknown `give` refuses an SB1 bank and the import sends nothing for one. Afterwards neither needs the fact. The new part gets the anchor `cut-lists`. No code.

The rule above all others: **a list never counts as complete when that was not shown.** Not shown means incomplete, with the rules of `src/ingest/SPEC.md` § Incomplete answer: what arrived is imported, and the imported day stays.

### The idea to assess
After a list for [from, to] is fetched, ask again for [from, day of the oldest item] and [day of the newest item, to]. If either answer has an item that the first list lacks, the list was cut: fetch shorter periods, or
mark the account incomplete.

A first assessment, for the spec phase to check: a new item is a good sign of a cut, but no new item shows nothing. With a server that gives at most 3 items, these cut lists would pass as complete:

| Case | Why the two requests find nothing |
|---|---|
| Ten items on one day | Oldest and newest day are the same, and each request can give the same 3 items |
| Items on days 1, 5, 9 and 20; the list has 1, 9 and 20 | The order in which the server cuts is not documented [?]. Only the two ends are asked for again, never the middle |
| The server ignores the days | Each request gives the first list again |

### Recommended instead, to be checked and worked out
- **Rule.** Let *M* be the highest number of items in one answer of the same fetch. An answer with fewer than *M* items was not cut, because the server has shown that it can give more. So the window is asked for again in two
  shorter parts that together cover it. When each part has fewer than *M* items, both are whole, and together they are the complete list. A part with *M* items is divided again or stays "not shown". This costs two extra
  requests, as the idea does, and needs neither the order of the list nor a comparison of items.
- **What it assumes** [U]: the server has one limit of at least 1 item, the same for each request of the fetch, and cuts only by that number. The spec states this as the meaning of "shown", and names what it cannot show: a limit
  that differs between requests, and a history that does not go back far enough. No request can show completeness without some assumption.
- **The days between the parts.** Whether both days of a window are included is unknown [?] (fact `sb1.personal_client.api.transaction_pages`). Parts that only touch could both leave out a day without a sign. So they overlap,
  and the spec says by how many days, how an item in both parts counts once, and which is the shortest period that can still be divided.

In scope:
- The assessment: the idea and the rule above, each with a proof or a counterexample, and the choice. If another rule is better, the spec says why.
- **Many items on one day.** A day cannot be divided. When a single day has *M* items, the list is not shown to be complete, unless another answer had more.
- **Few items.** One item, or all items on one day, gives no two parts with fewer than *M* items each. A quiet account would then stay incomplete, its imported day would stand still, and the alert "import stopped" would follow. The
  spec settles what else can show that such a list is whole: a longer period with more items, or a longer answer for another account of the bank in the same run (which assumes one limit for all accounts [U]).
- **An empty list.** Whether it counts as shown, by the assumption that a limit is at least 1. An empty answer with errors stays incomplete.
- **Items that arrive between the requests**, items that disappear, and items that move to another day when they are booked. None may make a cut list count as complete, and an item that was in the first list must not get lost
  unnoticed. A new item alone should not make a whole list incomplete when that can be avoided. The id of an item may change over sessions [V] (fact `sb1.personal_client.api.transaction_fields`), and two items can look the
  same, so the spec says what a comparison may use, if one is needed.
- **A server that ignores `rowLimit`**, cuts at a lower number without saying so, or ignores the days. Whether `rowLimit` is still sent; recommended: no, because no value is known to work.
- **Quota**: at most 60 requests an hour for each API [L] (fact `sb1.personal_client.api.request_limits`).
  - The table in `src/ingest/SPEC.md` § Quota already gives 30 for 5 accounts and `max_retries` 2 at worst. With three requests for each list it would be 90. So there is a limit on the number of requests, which counts retries, the
    second try after a refused token, and all accounts of the bank.
  - Which module counts, what holds for two runs within an hour, and how the accounts share the number, so that a later account still gets its first list.
  - When the number is used up, the remaining lists are "not shown". The app does not go on until the bank answers 429.
  - Where the number comes from: the fact is a text that code cannot read. Recommended: a new fact with only digits, from the same source and with the same label. Never a literal in code.
- **Faults in an extra request**: a 429, a network error, an ended access token, an answer with errors, an item without a readable day. The first list is kept and is incomplete.
- **What is stored.** The parser sees only stored texts, also days later, so they must hold everything that shows completeness. The form of `pages` after `rowLimit` goes, which items the batch gets from several answers, and what
  happens to a stored text of the old form.
- **The reasons in `incomplete`**: whether `row-limit` stays, or gets a name that says "not shown to be complete", and what the line of the import then says.
- **The fact is no longer needed**: `Sb1ReaderOptions`, `sb1ReaderOptions` and `give` (`src/consent-command/SPEC.md`), the import (`src/import-command/SPEC.md`), and `docs/runbooks/sb1-personal-client.md`. Whether the
  fact itself stays in `data/facts.json`.
- The longest time after a stop signal with more requests for each account, and whether `TimeoutStopSec=` of the import in `src/deployment/SPEC.md` still fits.
- The approved text and tests that become wrong, each named with its file, in `src/adapters/sb1`, `src/consent-command`, `src/import-command` and `src/ingest`, with their helpers and fixtures, and those of T189 if it is merged by then.
- Acceptance criteria, at most 12 for each code task, with invariants and synthetic examples. The examples have the three cases of the table above and each point in bold here. When one task is not enough, the spec divides the
  work so that each part can be merged on its own, and § Out of scope gets a `Follow-up task:` line for each, in order.
- An invariant for a property test: for any items, any limit of at least 1 and any order in which a fake server cuts, a list that counts as complete has every item of the window.

Not in this task:
- Code and tests.
- Finding the row limit, or sending any request to the bank to try it.
- What the import does with an incomplete answer (`src/ingest/SPEC.md` § Incomplete answer), and an item that can never be read, which has its own follow-up there.
- The aggregator route, credit cards, and asking for the list of accounts once for several accounts.
- The login, its scope and the tokens.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] CL1 **Options and request.** `Sb1ReaderOptions` has no `rowLimit`, and no request has a parameter of that name; a `transactionsRequest` with one is still refused. An `othersMost` of −1, 1.5 or `NaN` gives `RangeError` without a request.
- [ ] CL2 **Order.** `fetchAccount` sends the first list, the balance, and then at most the longer period, from 366 days before `from` to `to`.
- [ ] CL3 **No extra request** is sent for an empty list; a close list below `othersMost`; a list with errors; a body without a list `transactions`; a first list that failed; a balance with `access-refused` or `rate-limited`; and when the first list needed as many requests as one call may send (C7).
- [ ] CL4 **Faults.** For each error of a `GET`, and for an answer that is not JSON, has no list or has errors, the longer period is sent once, the first list and the balance stay as they were, `longer` is null, and `stoppedBy` is as in § Requests (null after a `client-error`).
- [ ] CL5 **Stored text.** `pages` has exactly the one text of § What is stored for a cut list, with the body unchanged. No item of the longer period is in the result. `requests` has the right numbers.
- [ ] CL6 **Parser, shape.** Each other form named in § What the parser gives, and a text of the old form, gives "shape". For any text the parser gives a result and never throws.
- [ ] CL7 **Parser, complete or not.** C1 to C8 give the named `incomplete`. An answer has `not-shown` exactly when it has no errors and its list is not whole. `pendingComplete` is false for every incomplete answer.
- [ ] CL8 **Facts.** With `api.row_limit` unknown, missing or of a wrong form, `sb1ReaderOptions` gives the options (Q5 and Q6, as changed below), `give` shows an address, and the import sends its requests. Each of the four facts that are still needed gives an error as before (SL14, as changed below).
- [ ] CL9 **Secrecy and wiring.** SF11 holds for the extra request, whose `op` is "transactions". `index.ts` also exports the type `Sb1RequestCount` and no other new name.
- [ ] CL10 **Invariants.** Property tests check all invariants below. Every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, repaired after the gate said no in rounds 1 and 2 (both S6); waits for its gate again.
- **Done:** § Cut lists in the SPEC of the SB1 adapter (CL1 to CL10), notes in four other SPECs that point to it, and one placeholder fact. The last session changed only the two tables of what changes, CL8 and two of the notes ("T190: hand-off spec").
- **The repair of S6, round 2:** SL14, its test of 10 pairs and "once the two facts are known" were not named. They are now, each with what holds instead. The row limit, the old reason, the needed facts, the number of requests and the users of
  the SB1 helpers were then searched for again, also in other words, in the SPECs, CLAUDE.md files, runbooks, ADRs, tests, helpers and fixtures. That added IB4, IX11, SF2, G2, SF11, the text on what the reader checks in an answer, the status line of
  the runbook, and `READER_NEEDED_KEYS` in `tests/helpers/consent-sb1.ts`. The rules of § Cut lists did not change. CL8 now points to Q5, Q6 and SL14.
- **The repair of S6, round 1:** the gate found approved tests that would fail and were not named: those of T189, and two files of the import command. Naming them was not enough. Without an extra request no list with items could be complete, so BV5 to
  BV8 could not hold. So the rule changed: the extra request now takes the place of a retry that was not needed, and is part of this step. An answer with errors has the reason `errors` and never `not-shown`. BV1 to BV9 and their
  tests then stay as they are. The tables "Approved tests that change" and "Approved text that changes" were made again, by file and case, from a search for the row limit and from reading the tests that run an SB1 import, their
  helpers and the SPECs that they test. A list of what stays was added.
- **Checked:** a small model of the rules, run once and not kept, gave the results of C1 to C8, and no cut list as complete in 300000 random cases. The approved tests were read, not run against new code, because there is none.
- **Next step:** the spec gate. Then the three follow-up tasks in § Out of scope of cut lists, in that order, and `pnpm task facts sb1.personal_client.api.requests_per_hour` before the third one.
- **Failing checks:** `pnpm test` has 9 failures, all in B11 and B14 of `src/actual-sync`, which fail inside the AI sandbox only (`docs/STATUS.md` § Known limits). All other tests pass, and so do the other parts of `pnpm check`, run separately after the last change of a SPEC.
- **Files changed:** `src/adapters/sb1/SPEC.md`, `src/consent-command/SPEC.md`, `src/import-command/SPEC.md`, `src/ingest/SPEC.md`, `src/reconcile/SPEC.md`, `data/facts.json`, `docs/STATUS.md`, this file; `docs/facts-log.md` by the facts
  session.

## Decisions and assumptions (with labels)
- The first assessment and the recommended rule were reasoned out when this task was written, and not tried. The spec phase checks both. [U]
- `rowLimit` is the maximum number of items returned; its default and its highest value are not documented. [V] (facts `sb1.personal_client.api.transaction_pages` and `.row_limit`)
- This replaces two rules of `src/adapters/sb1/SPEC.md`: that nothing is fetched while the row limit is unknown (§ Facts and options of the reader), and that dividing a window is out of scope (§ Out of scope of fetching). [V] (read there)
- The login scope is no longer unknown (fact `sb1.personal_client.api.login_scope`, 2026-12-31), so the row limit is the only unknown fact that stops `give`. Text that this task changes anyway and that still names both is
  corrected with it. [L]
- The balance check stays a second safeguard that can show a missing item later. It is not a reason to call a list complete. [U]
- The risk is security, as for the earlier specs of this module: the change is about requests to the bank and stored answers. The rules for money hold too. [U]
- It does not wait for T189, which adds tests only. If T189 is merged first, the spec also names the tests of T189 that change. [U]
- No new dependency, outside host, listening port or config option is expected. If the spec phase finds that a decision of the owner is needed, it stops with an `OWNER:` line. [U]
- A longer period is asked for, and the window is not divided yet: one request instead of two, and its proof needs no joined parts. [U]
- The recommended rule is not enough by itself: an item that moves to an earlier day between two requests can be in neither part. The rules for that are left to a follow-up, with notes in the SPEC. [U]
- A longer answer for another account counts only for a list whose items are at most two days apart, which no division can show. Without it a quiet account could stay incomplete for months. It assumes one limit for all accounts. [U]
- An empty list without errors is complete, because a limit is at least 1. `rowLimit` is no longer sent. [U]
- The reason `row-limit` becomes `not-shown`. A stored text of the old form gives "shape"; none can exist, so nothing stored is deleted or converted. [U]
- An extra request is never tried again, and the balance is asked for before it. [U]
- The extra request takes the place of a retry that the first list did not need: at most `maxRetries` + 1 requests for transactions in one call, or 2 when `maxRetries` is 0. So the most that a round can send does not rise for `maxRetries`
  of at least 1, and no module has to count over the accounts. This replaces the earlier choice of this task, a `maxRequests` from the caller. [U]
- With `maxRetries` 1, a first list that needed its retry stays `not-shown` until a later fetch. Accepted, because the next fetch repairs it. [U]
- An answer with errors is not judged for a cut and has only the reason `errors`, beside `skipped`. It is incomplete in any case, and approved lines of the import and the balance check stay true. [U]
- The fake bank of the import tests gets older items, so that approved tests keep their complete lines. This is better than making them expect incomplete ones, which would take away the test of the whole chain. [U]
- The placeholder fact `sb1.personal_client.api.requests_per_hour` [?] stays in `data/facts.json`, so that it can be read before the follow-up about dividing. Nothing in this part needs it. [U]
- The fact `row_limit` stays as a record that no code reads. [U]
- Q5 and Q6 keep their numbers and then say that an unknown or wrong row limit changes nothing. So SL14 still has Q1 to Q8, and CL8 has its examples. Only `row_limit` leaves the checks of SL14; the four other needed facts keep theirs. [U]
- The first version had 24 criteria, more than the limit of 12. This task keeps 10 (CL1 to CL10). Dividing a window, with one number of requests for all accounts, and passing the answers for other accounts are follow-ups with their own specs, so these points of "In scope" above are only
  noted here, not specified. What this part lacks makes a list incomplete, never complete. [U]
- The stored text keeps a list `lists` with one entry, so that dividing can add entries later without making stored texts invalid. [U]
- The rules and examples were worked out by hand and tried with a small model only (Progress). The property tests of the code task check them. [U]

## Before first use
- By the user of the app, once this is built: one month of a busy account compared with the bank by hand, to see that no item is missing from a list that counted as complete.
- By the user of the app, with their own access and outside this repository, once this is built: whether the list of an account with many items becomes complete within a day or two (one with few items can need the follow-up about other accounts), and whether the
  bank ever answers `rate-limited`. Only the rule is reported, never the data.
