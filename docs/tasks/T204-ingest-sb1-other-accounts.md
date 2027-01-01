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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The criteria are OM1 to OM10 of the section. The spec phase writes no new rule, unless the section has a gap. [U]
- One limit for all accounts of a bank stays an assumption (A1 in `src/adapters/sb1/SPEC.md` § Cut lists). If it is wrong, a close list that was cut can count as complete. No test can show it for the bank. [U]
- The risk is security: the route holds the access token and decides when the app stops asking the bank. [U]
- No new dependency, outside host, config option, stored field or exported name is expected. [L]

## Before first use
- By the user of the app, with their own access and outside this repository: the comparison of one month with the bank in `docs/runbooks/sb1-personal-client.md` § Checks by hand, also for an account with few items.
  Only the rule is reported, never the data.
