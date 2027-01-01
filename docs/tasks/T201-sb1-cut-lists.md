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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, in progress (stopped at the turn budget). Not ready for the spec gate.
- **Done:** the table "Approved text that changes" is carried out in `src/adapters/sb1/SPEC.md`, `src/adapters/sb1/CLAUDE.md`, `src/consent-command/SPEC.md` and `src/reconcile/SPEC.md`. § Cut lists names T201, T202 and T203, and has the two gaps below.
- **Left to do**, by the rows of that table, with the sentence above the table ("has changed them all") true only then:
  - `src/import-command/SPEC.md`: § One SB1 bank (the points "With the facts of today" and "T190"); the reasons in § Lines and exit codes; § Stop signal (with `max_retries` 0 one `request_timeout_ms` more); IB4; "Not a test" below IB12;
    the setup of the examples, "SB1 calls", IX1, IX3 to IX6, IX11, IX12; the open question about the login scope and the row limit.
  - `src/ingest/SPEC.md`: § Quota (the T190 note goes into the table: 2 × *n* without a fault; with *r* = 0 also 2 × *n* and 3 × *n*); § What is stored, and what is shown; § Parsing on the SB1 route; the longest time in § Notes for the import
    command; the setup of the examples; RX3 (`longer` 1, `not-shown`). PX4 keeps `row-limit`.
  - This file: copy CL1 to CL10 from the SPEC, as they are now (CL1 and CL3 changed).
  - `docs/STATUS.md`: current task, next task 1 and the two lines on the SB1 route that say that the row limit is waited for.
  - Then search all SPECs and `CLAUDE.md` files for `row.?limit`, `rowLimit` and `T190`, read the diff once, and run `pnpm check`.
- **Failing checks:** none known; `pnpm check` was not run in this session.
- **Next step:** a fresh spec session does "Left to do".
- **Files changed:** `src/adapters/sb1/SPEC.md`, `src/adapters/sb1/CLAUDE.md`, `src/consent-command/SPEC.md`, `src/reconcile/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Gap closed: a wrong `othersMost` makes `fetchAccount` reject with a `RangeError` before its other checks, and the error holds no value of the call. The section said only "gives `RangeError`". [U]
- Gap closed: no longer period is asked for when `from` is before `0001-01-01`, because the day 366 days earlier could not be written as `YYYY-MM-DD`. The list then stays `not-shown`. [U]
- `longer` and `others` are safe integers, as the row limit was in the old form. [U]
- The criteria are CL1 to CL10 of the section. The spec phase writes no new rule, unless the section has a gap. [U]
- The SPEC says that the runbook is in the `paths` of this task. Only a chore can have paths, so the runbook is T202, and the spec phase corrects that line. [V] (rules for new task files, read on 2027-01-01)
- The section names tests of T189 as tests that stay. When one of them fails, this task stops and reports it, as the section says. [V] (read there on 2027-01-01)
- The server's single limit for all requests, and a cut by number only (A1 and A2), stay assumptions. No test can show them for the bank. [U]
- The risk is security, because the task changes requests to the bank and the form of stored answers. The rules for money hold too. [U]
- No new dependency, outside host, config option or stored field is expected. [L]

## Before first use
- By the user of the app, with their own access and outside this repository: compare one month of a busy account with the bank by hand, to see that no item is missing from a list that counted as complete. Only the rule is
  reported, never the data.
