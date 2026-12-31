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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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

## Before first use
- By the user of the app, with their own access and outside this repository, once this is built: whether the list of an account with few items and that of one with many both become complete within a day or two, and whether the
  bank ever answers `rate-limited`. Only the rule is reported, never the data.
