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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The route is the right place to keep the number, because it lives for one run and is called for one account at a time. [L]
- The list of accounts of a bank is not asked for more often, and no extra request is added by this part. [U]
- The task waits for T201, so that the spec can be checked against the code of the reader. [U]
- The risk is security, as for the earlier specs of this route: it holds the access token and decides when the app stops asking the bank. [U]
- No new dependency, outside host, config option or stored field is expected. If the spec phase finds that a decision of the owner is needed, it stops with an `OWNER:` line. [U]
